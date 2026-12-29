<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useDebounceFn } from '@vueuse/core'
import {
  Archive,
  Check,
  Code2,
  Columns2,
  Copy,
  Crop,
  Download,
  FlipHorizontal,
  FlipVertical,
  Image as ImageIcon,
  ImagePlus,
  Link2,
  Loader2,
  Lock,
  MoveHorizontal,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  Sparkles,
  Stamp,
  Trash2,
  Unlock,
  Upload,
  X,
} from 'lucide-vue-next'
import {
  buildOutputFileName,
  buildZipArchive,
  blobToDataUrl,
  clampCropRect,
  COMPRESSION_PRESETS,
  computeAspectCropRect,
  computeSavingsPercent,
  createDefaultImageOptions,
  CROP_ASPECT_PRESETS,
  formatFileSize,
  generateSampleImageFile,
  ICO_SIZES,
  IMAGE_FILTER_PRESETS,
  IMAGE_FORMAT_INFO,
  IMAGE_FORMATS,
  loadImageFromBlob,
  processImageToBlob,
  QUICK_BG_COLORS,
  type CropRect,
  type ImageFilterPreset,
  type ImageOutputFormat,
  type ImageProcessOptions,
  type ImageProcessResult,
  type WatermarkPosition,
} from '@/utils/tools/imageTool'
import ToolPageHeader from '@/components/common/ToolPageHeader.vue'
import Badge from '@/components/ui/badge/Badge.vue'
import Button from '@/components/ui/button/Button.vue'
import Card from '@/components/ui/card/Card.vue'
import Input from '@/components/ui/input/Input.vue'
import Switch from '@/components/ui/switch/Switch.vue'
import Tabs from '@/components/ui/tabs/Tabs.vue'
import TabsContent from '@/components/ui/tabs/TabsContent.vue'
import TabsList from '@/components/ui/tabs/TabsList.vue'
import TabsTrigger from '@/components/ui/tabs/TabsTrigger.vue'

interface QueueItem {
  id: string
  file: File
  name: string
  originalUrl: string
  originalSize: number
  width: number
  height: number
  imageEl: HTMLImageElement
  options: ImageProcessOptions
  result: ImageProcessResult | null
  resultUrl: string
  processing: boolean
  renderToken: number
}

type ViewMode = 'compare' | 'result' | 'sideBySide'
type ControlTab = 'convert' | 'resize' | 'filter' | 'watermark'
type CropDragMode = 'move' | 'nw' | 'ne' | 'sw' | 'se' | null

const { t } = useI18n()

const fileInputRef = ref<HTMLInputElement | null>(null)
const compareContainerRef = ref<HTMLElement | null>(null)
const cropStageRef = ref<HTMLElement | null>(null)

const queue = ref<QueueItem[]>([])
const activeId = ref<string | null>(null)
const activeTab = ref<ControlTab>('convert')
const viewMode = ref<ViewMode>('compare')
const splitPercent = ref(50)
const isDraggingFile = ref(false)
const isDraggingSplit = ref(false)
const isExportingZip = ref(false)
const isLoadingSample = ref(false)

/** 裁剪交互状态 */
const isCropMode = ref(false)
const draftCrop = ref<CropRect>({ x: 0.05, y: 0.05, width: 0.9, height: 0.9 })
const selectedAspectId = ref<string>('free')
const cropDragMode = ref<CropDragMode>(null)
const cropDragStart = ref<{ x: number; y: number; rect: CropRect }>({
  x: 0,
  y: 0,
  rect: { x: 0, y: 0, width: 1, height: 1 },
})

/** 轻提示消息 */
const toast = ref<{ message: string; type: 'success' | 'error' } | null>(null)
let toastTimer: ReturnType<typeof setTimeout> | null = null

let itemSeq = 0

function showToast(message: string, type: 'success' | 'error' = 'success') {
  toast.value = { message, type }
  if (toastTimer) clearTimeout(toastTimer)
  toastTimer = setTimeout(() => {
    toast.value = null
  }, 2600)
}

const activeItem = computed<QueueItem | null>(() => {
  if (!activeId.value) return queue.value[0] ?? null
  return queue.value.find((item) => item.id === activeId.value) ?? queue.value[0] ?? null
})

const currentFormatInfo = computed(() => {
  const fmt = activeItem.value?.options.format ?? 'webp'
  return IMAGE_FORMAT_INFO[fmt]
})

const savingsPercent = computed(() => {
  const item = activeItem.value
  if (!item || !item.result) return 0
  return computeSavingsPercent(item.originalSize, item.result.size)
})

const activeFilterPresetId = computed(() => {
  const opts = activeItem.value?.options
  if (!opts) return 'none'
  const match = IMAGE_FILTER_PRESETS.find((preset) => {
    const v = preset.values
    return (
      opts.brightness === v.brightness &&
      opts.contrast === v.contrast &&
      opts.saturation === v.saturation &&
      opts.hue === v.hue &&
      opts.blur === v.blur &&
      opts.grayscale === v.grayscale &&
      opts.sepia === v.sepia &&
      opts.invert === v.invert
    )
  })
  return match?.id ?? ''
})

const watermarkPositions: WatermarkPosition[] = [
  'tile',
  'bottom-right',
  'bottom-left',
  'top-right',
  'top-left',
  'center',
]

const resizeQuickWidths = [1920, 1280, 800, 512, 256, 128]

/** 释放单条队列项创建的 Object URL */
function revokeItemUrls(item: QueueItem) {
  if (item.originalUrl) URL.revokeObjectURL(item.originalUrl)
  if (item.resultUrl) URL.revokeObjectURL(item.resultUrl)
}

/** 处理并刷新指定队列项的输出结果 */
async function renderQueueItem(item: QueueItem) {
  const token = item.renderToken + 1
  item.renderToken = token
  item.processing = true

  try {
    const res = await processImageToBlob(item.imageEl, item.options)
    // 若已有更新的渲染请求，丢弃过期结果
    if (item.renderToken !== token) return
    const nextUrl = URL.createObjectURL(res.blob)
    if (item.resultUrl) URL.revokeObjectURL(item.resultUrl)
    item.result = res
    item.resultUrl = nextUrl
  } catch {
    if (item.renderToken === token) {
      showToast(t('tools.image.processFailed'), 'error')
    }
  } finally {
    if (item.renderToken === token) {
      item.processing = false
    }
  }
}

const debouncedRenderActive = useDebounceFn(() => {
  if (activeItem.value) {
    void renderQueueItem(activeItem.value)
  }
}, 140)

/** 监听当前激活项的参数变化，防抖实时重新渲染 */
watch(
  () => (activeItem.value ? JSON.stringify(activeItem.value.options) : ''),
  () => {
    if (activeItem.value) {
      debouncedRenderActive()
    }
  },
)

/** 导入一个或多个图片文件到队列 */
async function ingestFiles(fileList: FileList | File[]) {
  const files = Array.from(fileList).filter((file) => {
    return file.type.startsWith('image/') || /\.(png|jpe?g|webp|bmp|gif|svg|ico|avif)$/i.test(file.name)
  })
  if (files.length === 0) {
    showToast(t('tools.image.loadFailed'), 'error')
    return
  }

  let firstAddedId: string | null = null
  for (const file of files) {
    try {
      const img = await loadImageFromBlob(file)
      const id = `img-${Date.now()}-${itemSeq++}`
      const originalUrl = URL.createObjectURL(file)
      const item: QueueItem = {
        id,
        file,
        name: file.name || `image-${itemSeq}.png`,
        originalUrl,
        originalSize: file.size,
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
        imageEl: img,
        options: createDefaultImageOptions(),
        result: null,
        resultUrl: '',
        processing: false,
        renderToken: 0,
      }
      queue.value.push(item)
      if (!firstAddedId) firstAddedId = id
      void renderQueueItem(item)
    } catch {
      showToast(t('tools.image.loadFailed'), 'error')
    }
  }

  if (firstAddedId && !activeId.value) {
    activeId.value = firstAddedId
  } else if (firstAddedId && files.length === 1) {
    activeId.value = firstAddedId
  }
}

function triggerFilePicker() {
  fileInputRef.value?.click()
}

function onFileInputChange(event: Event) {
  const input = event.target as HTMLInputElement
  if (input.files && input.files.length > 0) {
    void ingestFiles(input.files)
  }
  input.value = ''
}

function onDropFiles(event: DragEvent) {
  isDraggingFile.value = false
  const files = event.dataTransfer?.files
  if (files && files.length > 0) {
    void ingestFiles(files)
  }
}

function onPasteImage(event: ClipboardEvent) {
  const items = event.clipboardData?.items
  if (!items) return
  const files: File[] = []
  for (const item of Array.from(items)) {
    if (item.kind === 'file' && item.type.startsWith('image/')) {
      const file = item.getAsFile()
      if (file) files.push(file)
    }
  }
  if (files.length > 0) {
    event.preventDefault()
    void ingestFiles(files)
  }
}

async function loadSampleImage() {
  isLoadingSample.value = true
  try {
    const sampleFile = await generateSampleImageFile()
    await ingestFiles([sampleFile])
  } catch {
    showToast(t('tools.image.loadFailed'), 'error')
  } finally {
    isLoadingSample.value = false
  }
}

function removeQueueItem(id: string) {
  const idx = queue.value.findIndex((item) => item.id === id)
  if (idx === -1) return
  const [removed] = queue.value.splice(idx, 1)
  revokeItemUrls(removed)
  if (activeId.value === id) {
    activeId.value = queue.value[Math.min(idx, queue.value.length - 1)]?.id ?? null
    isCropMode.value = false
  }
}

function clearQueue() {
  for (const item of queue.value) {
    revokeItemUrls(item)
  }
  queue.value = []
  activeId.value = null
  isCropMode.value = false
}

function selectQueueItem(id: string) {
  activeId.value = id
  isCropMode.value = false
}

/** 将当前参数（保留各自裁剪状态）同步应用到全部队列图片 */
async function applySettingsToAll() {
  const current = activeItem.value
  if (!current || queue.value.length <= 1) return
  const sourceOpts = current.options
  for (const item of queue.value) {
    if (item.id === current.id) continue
    item.options = {
      ...sourceOpts,
      crop: item.options.crop ? { ...item.options.crop } : null,
      resizeWidth: 0,
      resizeHeight: 0,
    }
    void renderQueueItem(item)
  }
  showToast(t('tools.image.appliedAll'))
}

/** 快捷设置格式与压缩预设 */
function setFormat(format: ImageOutputFormat) {
  if (!activeItem.value) return
  activeItem.value.options.format = format
}

function applyCompressionPreset(presetId: 'tiny' | 'balanced' | 'hd' | 'lossless') {
  if (!activeItem.value) return
  const preset = COMPRESSION_PRESETS.find((p) => p.id === presetId)
  if (!preset) return
  activeItem.value.options.format = preset.format
  activeItem.value.options.quality = preset.quality
}

/** 尺寸输入与宽高比联动 */
function getEffectiveBaseSize(item: QueueItem) {
  const crop = item.options.crop ?? { x: 0, y: 0, width: 1, height: 1 }
  const cw = Math.max(1, Math.round(item.width * crop.width))
  const ch = Math.max(1, Math.round(item.height * crop.height))
  const norm = ((item.options.rotateDeg % 360) + 360) % 360
  return norm === 90 || norm === 270 ? { w: ch, h: cw } : { w: cw, h: ch }
}

function onWidthInput(raw: string | number) {
  const item = activeItem.value
  if (!item) return
  const val = Math.max(0, Math.min(8192, Number(raw) || 0))
  item.options.resizeWidth = val
  if (val > 0) {
    item.options.scalePercent = 100
    if (item.options.lockAspectRatio) {
      const base = getEffectiveBaseSize(item)
      item.options.resizeHeight = Math.max(1, Math.round((val * base.h) / base.w))
    }
  } else if (item.options.lockAspectRatio) {
    item.options.resizeHeight = 0
  }
}

function onHeightInput(raw: string | number) {
  const item = activeItem.value
  if (!item) return
  const val = Math.max(0, Math.min(8192, Number(raw) || 0))
  item.options.resizeHeight = val
  if (val > 0) {
    item.options.scalePercent = 100
    if (item.options.lockAspectRatio) {
      const base = getEffectiveBaseSize(item)
      item.options.resizeWidth = Math.max(1, Math.round((val * base.w) / base.h))
    }
  } else if (item.options.lockAspectRatio) {
    item.options.resizeWidth = 0
  }
}

function onScaleChange(raw: number) {
  const item = activeItem.value
  if (!item) return
  item.options.scalePercent = raw
  item.options.resizeWidth = 0
  item.options.resizeHeight = 0
}

function applyQuickWidth(width: number) {
  const item = activeItem.value
  if (!item) return
  const base = getEffectiveBaseSize(item)
  item.options.scalePercent = 100
  item.options.resizeWidth = width
  item.options.resizeHeight = Math.max(1, Math.round((width * base.h) / base.w))
}

function resetResize() {
  const item = activeItem.value
  if (!item) return
  item.options.resizeWidth = 0
  item.options.resizeHeight = 0
  item.options.scalePercent = 100
}

function rotateBy(delta: number) {
  const item = activeItem.value
  if (!item) return
  item.options.rotateDeg = ((item.options.rotateDeg + delta) % 360 + 360) % 360
  if (item.options.resizeWidth > 0 && item.options.resizeHeight > 0 && Math.abs(delta) === 90) {
    const tmp = item.options.resizeWidth
    item.options.resizeWidth = item.options.resizeHeight
    item.options.resizeHeight = tmp
  }
}

/** 滤镜预设与重置 */
function applyFilterPreset(preset: ImageFilterPreset) {
  const item = activeItem.value
  if (!item) return
  Object.assign(item.options, preset.values)
}

function resetFilters() {
  applyFilterPreset(IMAGE_FILTER_PRESETS[0])
}

/** 重置全部参数 */
function resetAllOptions() {
  const item = activeItem.value
  if (!item) return
  item.options = createDefaultImageOptions()
  isCropMode.value = false
}

/** 交互式裁剪控制 */
function enterCropMode() {
  const item = activeItem.value
  if (!item) return
  draftCrop.value = item.options.crop
    ? { ...item.options.crop }
    : { x: 0.05, y: 0.05, width: 0.9, height: 0.9 }
  isCropMode.value = true
}

function selectCropAspect(id: string, ratio: number) {
  selectedAspectId.value = id
  const item = activeItem.value
  if (!item || ratio <= 0) return
  draftCrop.value = computeAspectCropRect(item.width, item.height, ratio)
}

function applyCrop() {
  const item = activeItem.value
  if (!item) return
  item.options.crop = clampCropRect(draftCrop.value)
  item.options.resizeWidth = 0
  item.options.resizeHeight = 0
  isCropMode.value = false
}

function clearCrop() {
  const item = activeItem.value
  if (!item) return
  item.options.crop = null
  item.options.resizeWidth = 0
  item.options.resizeHeight = 0
  isCropMode.value = false
}

function startCropDrag(mode: CropDragMode, event: PointerEvent) {
  if (!mode) return
  event.stopPropagation()
  event.preventDefault()
  cropDragMode.value = mode
  cropDragStart.value = {
    x: event.clientX,
    y: event.clientY,
    rect: { ...draftCrop.value },
  }
  window.addEventListener('pointermove', onCropDragMove)
  window.addEventListener('pointerup', stopCropDrag)
}

function onCropDragMove(event: PointerEvent) {
  const stage = cropStageRef.value
  const item = activeItem.value
  if (!stage || !item || !cropDragMode.value) return
  const bounds = stage.getBoundingClientRect()
  if (bounds.width <= 0 || bounds.height <= 0) return

  const dx = (event.clientX - cropDragStart.value.x) / bounds.width
  const dy = (event.clientY - cropDragStart.value.y) / bounds.height
  const start = cropDragStart.value.rect
  const aspectPreset = CROP_ASPECT_PRESETS.find((p) => p.id === selectedAspectId.value)
  const targetRatio = aspectPreset && aspectPreset.ratio > 0 ? aspectPreset.ratio : 0
  const imgRatio = item.width / item.height

  if (cropDragMode.value === 'move') {
    draftCrop.value = clampCropRect({
      x: start.x + dx,
      y: start.y + dy,
      width: start.width,
      height: start.height,
    })
    return
  }

  let { x, y, width, height } = start
  const minSize = 0.06

  if (cropDragMode.value.includes('e')) {
    width = Math.max(minSize, Math.min(1 - x, start.width + dx))
  }
  if (cropDragMode.value.includes('s')) {
    height = Math.max(minSize, Math.min(1 - y, start.height + dy))
  }
  if (cropDragMode.value.includes('w')) {
    const newX = Math.max(0, Math.min(start.x + start.width - minSize, start.x + dx))
    width = start.width + (start.x - newX)
    x = newX
  }
  if (cropDragMode.value.includes('n')) {
    const newY = Math.max(0, Math.min(start.y + start.height - minSize, start.y + dy))
    height = start.height + (start.y - newY)
    y = newY
  }

  // 若锁定裁剪比例，以宽度为准联动高度（超出边界时回退）
  if (targetRatio > 0) {
    const linkedH = (width * imgRatio) / targetRatio
    if (y + linkedH <= 1 && linkedH >= minSize) {
      if (cropDragMode.value.includes('n')) {
        y = Math.max(0, start.y + start.height - linkedH)
      }
      height = linkedH
    } else {
      height = Math.min(1 - y, Math.max(minSize, height))
      width = Math.min(1 - x, (height * targetRatio) / imgRatio)
    }
  }

  draftCrop.value = clampCropRect({ x, y, width, height }, minSize)
}

function stopCropDrag() {
  cropDragMode.value = null
  window.removeEventListener('pointermove', onCropDragMove)
  window.removeEventListener('pointerup', stopCropDrag)
}

/** 前后对比滑块拖拽 */
function updateSplitFromClientX(clientX: number) {
  const container = compareContainerRef.value
  if (!container) return
  const rect = container.getBoundingClientRect()
  if (rect.width <= 0) return
  const pct = ((clientX - rect.left) / rect.width) * 100
  splitPercent.value = Math.max(0, Math.min(100, Number(pct.toFixed(1))))
}

function startSplitDrag(event: PointerEvent) {
  event.preventDefault()
  isDraggingSplit.value = true
  updateSplitFromClientX(event.clientX)
  window.addEventListener('pointermove', onSplitDragMove)
  window.addEventListener('pointerup', stopSplitDrag)
}

function onSplitDragMove(event: PointerEvent) {
  if (!isDraggingSplit.value) return
  updateSplitFromClientX(event.clientX)
}

function stopSplitDrag() {
  isDraggingSplit.value = false
  window.removeEventListener('pointermove', onSplitDragMove)
  window.removeEventListener('pointerup', stopSplitDrag)
}

/** 下载当前处理后图片 */
function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function downloadActiveImage() {
  const item = activeItem.value
  if (!item || !item.result) return
  downloadBlob(item.result.blob, buildOutputFileName(item.name, item.options.format))
}

/** 批量打包下载全部队列图片为 ZIP */
async function downloadAllAsZip() {
  if (queue.value.length === 0) return
  isExportingZip.value = true
  try {
    const entries: Array<{ name: string; data: Uint8Array }> = []
    const usedNames = new Map<string, number>()

    for (const item of queue.value) {
      const res = item.result ?? (await processImageToBlob(item.imageEl, item.options))
      let filename = buildOutputFileName(item.name, item.options.format)
      const count = usedNames.get(filename) ?? 0
      usedNames.set(filename, count + 1)
      if (count > 0) {
        filename = filename.replace(/(\.[^.]+)$/, `-${count}$1`)
      }
      entries.push({ name: filename, data: new Uint8Array(await res.blob.arrayBuffer()) })
    }

    const zipBytes = buildZipArchive(entries)
    const zipBlob = new Blob([zipBytes.buffer as ArrayBuffer], { type: 'application/zip' })
    downloadBlob(zipBlob, `candy-images-${Date.now()}.zip`)
    showToast(t('tools.image.zipExported'))
  } catch {
    showToast(t('tools.image.processFailed'), 'error')
  } finally {
    isExportingZip.value = false
  }
}

/** 复制处理后图片到剪贴板（统一转为 PNG 提高浏览器兼容性） */
async function copyActiveAsPng() {
  const item = activeItem.value
  if (!item) return
  try {
    if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
      throw new Error('CLIPBOARD_IMAGE_UNSUPPORTED')
    }
    const pngRes =
      item.result && item.result.mime === 'image/png'
        ? item.result
        : await processImageToBlob(item.imageEl, { ...item.options, format: 'png' })
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngRes.blob })])
    showToast(t('tools.image.copiedPng'))
  } catch {
    showToast(t('tools.image.copiedPngFailed'), 'error')
  }
}

/** 复制处理后图片的 Base64 Data URL */
async function copyActiveAsBase64() {
  const item = activeItem.value
  if (!item || !item.result) return
  try {
    const dataUrl = await blobToDataUrl(item.result.blob)
    await navigator.clipboard.writeText(dataUrl)
    showToast(t('tools.image.copiedBase64'))
  } catch {
    showToast(t('tools.image.processFailed'), 'error')
  }
}

onMounted(() => {
  window.addEventListener('paste', onPasteImage)
})

onBeforeUnmount(() => {
  window.removeEventListener('paste', onPasteImage)
  stopCropDrag()
  stopSplitDrag()
  if (toastTimer) clearTimeout(toastTimer)
  for (const item of queue.value) {
    revokeItemUrls(item)
  }
})
</script>

<template>
  <div class="space-y-4">
    <ToolPageHeader tool-id="image" />

    <!-- 隐藏的多文件选择输入 -->
    <input
      ref="fileInputRef"
      type="file"
      accept="image/*"
      multiple
      class="hidden"
      @change="onFileInputChange"
    />

    <!-- 顶部轻提示 -->
    <Transition name="page-fade">
      <div
        v-if="toast"
        :class="[
          'fixed right-5 bottom-5 z-50 flex items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-medium shadow-lg backdrop-blur-xl',
          toast.type === 'success'
            ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
            : 'border-destructive/30 bg-destructive/15 text-destructive',
        ]"
      >
        <Check v-if="toast.type === 'success'" class="size-4" />
        <X v-else class="size-4" />
        <span>{{ toast.message }}</span>
      </div>
    </Transition>

    <!-- 空状态：拖拽上传引导区 -->
    <Card
      v-if="queue.length === 0"
      class="p-6 sm:p-10"
      @dragover.prevent="isDraggingFile = true"
      @dragleave.prevent="isDraggingFile = false"
      @drop.prevent="onDropFiles"
    >
      <div
        :class="[
          'flex min-h-[380px] flex-col items-center justify-center rounded-2xl border-2 border-dashed p-8 text-center transition-all duration-200',
          isDraggingFile
            ? 'border-primary bg-primary/8 scale-[1.01]'
            : 'border-border/80 bg-muted/20 hover:border-primary/50 hover:bg-muted/35',
        ]"
      >
        <div
          class="mb-5 flex size-20 items-center justify-center rounded-3xl bg-gradient-to-br from-orange-500 via-pink-500 to-violet-500 text-white shadow-lg shadow-pink-500/20"
        >
          <Upload class="size-9" />
        </div>
        <h2 class="text-xl font-bold tracking-tight sm:text-2xl">
          {{ t('tools.image.dropTitle') }}
        </h2>
        <p class="mt-2 max-w-xl text-sm text-muted-foreground">
          {{ t('tools.image.dropSubtitle') }}
        </p>
        <div class="mt-6 flex flex-wrap items-center justify-center gap-3">
          <Button variant="candy" size="lg" @click="triggerFilePicker">
            <ImagePlus class="size-4" />
            <span>{{ t('tools.image.pickImages') }}</span>
          </Button>
          <Button variant="outline" size="lg" :disabled="isLoadingSample" @click="loadSampleImage">
            <Loader2 v-if="isLoadingSample" class="size-4 animate-spin" />
            <Sparkles v-else class="size-4" />
            <span>{{ t('tools.image.loadSample') }}</span>
          </Button>
        </div>

        <!-- 功能速览标签 -->
        <div class="mt-8 flex flex-wrap items-center justify-center gap-2 text-xs text-muted-foreground">
          <Badge variant="outline">WebP / JPEG / PNG / BMP / ICO</Badge>
          <Badge variant="outline">{{ t('tools.image.tabs.convert') }}</Badge>
          <Badge variant="outline">{{ t('tools.image.tabs.resize') }}</Badge>
          <Badge variant="outline">{{ t('tools.image.tabs.filter') }}</Badge>
          <Badge variant="outline">{{ t('tools.image.tabs.watermark') }}</Badge>
          <Badge variant="outline">ZIP</Badge>
        </div>
      </div>
    </Card>

    <!-- 已导入图片：队列条 + 双栏处理工作台 -->
    <div v-else class="space-y-4">
      <!-- 批量图片队列栏 -->
      <Card
        class="p-3 sm:p-4"
        @dragover.prevent="isDraggingFile = true"
        @dragleave.prevent="isDraggingFile = false"
        @drop.prevent="onDropFiles"
      >
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex items-center gap-2">
            <span class="text-sm font-semibold">
              {{ t('tools.image.queueTitle', { count: queue.length }) }}
            </span>
            <Button variant="outline" size="sm" @click="triggerFilePicker">
              <ImagePlus class="size-3.5" />
              <span>{{ t('tools.image.addMore') }}</span>
            </Button>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <Button
              v-if="queue.length > 1"
              variant="outline"
              size="sm"
              @click="applySettingsToAll"
            >
              <Copy class="size-3.5" />
              <span>{{ t('tools.image.applyToAll') }}</span>
            </Button>
            <Button
              v-if="queue.length > 1"
              variant="candy"
              size="sm"
              :disabled="isExportingZip"
              @click="downloadAllAsZip"
            >
              <Loader2 v-if="isExportingZip" class="size-3.5 animate-spin" />
              <Archive v-else class="size-3.5" />
              <span>{{ t('tools.image.downloadZip') }}</span>
            </Button>
            <Button variant="ghost" size="sm" class="text-destructive hover:text-destructive" @click="clearQueue">
              <Trash2 class="size-3.5" />
              <span>{{ t('tools.image.clearAll') }}</span>
            </Button>
          </div>
        </div>

        <!-- 缩略图横向列表 -->
        <div class="mt-3 flex gap-2.5 overflow-x-auto pb-1">
          <div
            v-for="item in queue"
            :key="item.id"
            :class="[
              'group relative flex shrink-0 cursor-pointer items-center gap-2.5 rounded-xl border p-2 pr-8 transition-all',
              activeItem?.id === item.id
                ? 'border-primary bg-primary/8 shadow-xs'
                : 'border-border/70 bg-background/60 hover:border-primary/40',
            ]"
            @click="selectQueueItem(item.id)"
          >
            <img
              :src="item.originalUrl"
              :alt="item.name"
              class="size-10 rounded-lg border bg-muted object-cover"
            />
            <div class="min-w-0 max-w-[140px]">
              <div class="truncate text-xs font-medium">{{ item.name }}</div>
              <div class="text-[11px] text-muted-foreground">
                {{ formatFileSize(item.originalSize) }}
                <template v-if="item.result">
                  → {{ formatFileSize(item.result.size) }}
                </template>
              </div>
            </div>
            <button
              type="button"
              class="absolute top-1.5 right-1.5 rounded-md p-0.5 text-muted-foreground opacity-70 transition-colors hover:bg-destructive/15 hover:text-destructive hover:opacity-100"
              :aria-label="t('common.clear')"
              @click.stop="removeQueueItem(item.id)"
            >
              <X class="size-3.5" />
            </button>
          </div>
        </div>
      </Card>

      <!-- 主工作台 -->
      <div v-if="activeItem" class="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <!-- 左侧：实时预览与对比画布 -->
        <Card class="flex flex-col gap-4 p-4 sm:p-5 lg:col-span-7">
          <!-- 顶部视图模式栏 -->
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="inline-flex rounded-xl bg-muted p-1">
              <button
                type="button"
                :class="[
                  'inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-all cursor-pointer',
                  !isCropMode && viewMode === 'compare'
                    ? 'bg-background text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground',
                ]"
                @click="isCropMode = false; viewMode = 'compare'"
              >
                <MoveHorizontal class="size-3.5" />
                <span>{{ t('tools.image.viewModes.compare') }}</span>
              </button>
              <button
                type="button"
                :class="[
                  'inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-all cursor-pointer',
                  !isCropMode && viewMode === 'result'
                    ? 'bg-background text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground',
                ]"
                @click="isCropMode = false; viewMode = 'result'"
              >
                <ImageIcon class="size-3.5" />
                <span>{{ t('tools.image.viewModes.result') }}</span>
              </button>
              <button
                type="button"
                :class="[
                  'inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-all cursor-pointer',
                  !isCropMode && viewMode === 'sideBySide'
                    ? 'bg-background text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground',
                ]"
                @click="isCropMode = false; viewMode = 'sideBySide'"
              >
                <Columns2 class="size-3.5" />
                <span>{{ t('tools.image.viewModes.sideBySide') }}</span>
              </button>
            </div>

            <div class="flex items-center gap-2">
              <Button
                :variant="isCropMode ? 'default' : 'outline'"
                size="sm"
                @click="isCropMode ? applyCrop() : enterCropMode()"
              >
                <Crop class="size-3.5" />
                <span>{{ isCropMode ? t('tools.image.applyCrop') : t('tools.image.enterCrop') }}</span>
              </Button>
              <Button v-if="isCropMode" variant="ghost" size="sm" @click="isCropMode = false">
                <X class="size-3.5" />
              </Button>
            </div>
          </div>

          <!-- 裁剪比例工具条 -->
          <div
            v-if="isCropMode"
            class="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-muted/40 px-3 py-2"
          >
            <div class="flex flex-wrap items-center gap-1.5">
              <button
                v-for="preset in CROP_ASPECT_PRESETS"
                :key="preset.id"
                type="button"
                :class="[
                  'rounded-lg border px-2.5 py-1 text-xs font-medium transition-all cursor-pointer',
                  selectedAspectId === preset.id
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-border bg-background hover:border-primary/40',
                ]"
                @click="selectCropAspect(preset.id, preset.ratio)"
              >
                {{ preset.id === 'free' ? t('tools.image.cropFree') : preset.id }}
              </button>
            </div>
            <span class="text-xs text-muted-foreground">{{ t('tools.image.cropHint') }}</span>
          </div>

          <!-- 画布预览区（带透明棋盘格底纹） -->
          <div
            class="image-checkerboard relative flex min-h-[340px] max-h-[540px] flex-1 items-center justify-center overflow-hidden rounded-2xl border p-4"
          >
            <!-- 处理中指示器 -->
            <div
              v-if="activeItem.processing"
              class="absolute top-3 right-3 z-30 inline-flex items-center gap-1.5 rounded-full border bg-background/85 px-2.5 py-1 text-xs font-medium shadow-xs backdrop-blur"
            >
              <Loader2 class="size-3.5 animate-spin text-primary" />
              <span>{{ t('tools.image.processing') }}</span>
            </div>

            <!-- 1. 裁剪模式画布 -->
            <div
              v-if="isCropMode"
              ref="cropStageRef"
              class="relative inline-block max-h-[480px] max-w-full select-none overflow-hidden rounded-lg shadow-sm"
            >
              <img
                :src="activeItem.originalUrl"
                :alt="activeItem.name"
                draggable="false"
                class="block max-h-[480px] max-w-full object-contain"
              />
              <!-- 裁剪框 -->
              <div
                class="absolute border-2 border-white shadow-[0_0_0_9999px_rgba(0,0,0,0.52)] cursor-move touch-none"
                :style="{
                  left: `${draftCrop.x * 100}%`,
                  top: `${draftCrop.y * 100}%`,
                  width: `${draftCrop.width * 100}%`,
                  height: `${draftCrop.height * 100}%`,
                }"
                @pointerdown="startCropDrag('move', $event)"
              >
                <!-- 三分法辅助线 -->
                <div class="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3">
                  <div v-for="n in 9" :key="n" class="border border-white/30" />
                </div>
                <!-- 四角拖拽手柄 -->
                <button
                  type="button"
                  aria-label="nw"
                  class="absolute -top-2 -left-2 size-4 rounded-full border-2 border-primary bg-white shadow cursor-nwse-resize"
                  @pointerdown="startCropDrag('nw', $event)"
                />
                <button
                  type="button"
                  aria-label="ne"
                  class="absolute -top-2 -right-2 size-4 rounded-full border-2 border-primary bg-white shadow cursor-nesw-resize"
                  @pointerdown="startCropDrag('ne', $event)"
                />
                <button
                  type="button"
                  aria-label="sw"
                  class="absolute -bottom-2 -left-2 size-4 rounded-full border-2 border-primary bg-white shadow cursor-nesw-resize"
                  @pointerdown="startCropDrag('sw', $event)"
                />
                <button
                  type="button"
                  aria-label="se"
                  class="absolute -bottom-2 -right-2 size-4 rounded-full border-2 border-primary bg-white shadow cursor-nwse-resize"
                  @pointerdown="startCropDrag('se', $event)"
                />
              </div>
            </div>

            <!-- 2. 滑块对比模式 -->
            <div
              v-else-if="viewMode === 'compare'"
              ref="compareContainerRef"
              class="relative inline-block max-h-[480px] max-w-full select-none overflow-hidden rounded-xl shadow-sm touch-none cursor-ew-resize"
              @pointerdown="startSplitDrag"
            >
              <!-- 底层：处理后结果 -->
              <img
                :src="activeItem.resultUrl || activeItem.originalUrl"
                :alt="t('tools.image.result')"
                draggable="false"
                class="block max-h-[480px] max-w-full object-contain"
              />
              <!-- 顶层：原图（按滑块比例裁剪） -->
              <img
                :src="activeItem.originalUrl"
                :alt="t('tools.image.original')"
                draggable="false"
                class="pointer-events-none absolute inset-0 size-full object-contain"
                :style="{ clipPath: `inset(0 ${100 - splitPercent}% 0 0)` }"
              />
              <!-- 角标 -->
              <span
                class="pointer-events-none absolute top-2.5 left-2.5 rounded-full bg-black/55 px-2.5 py-0.5 text-[11px] font-medium text-white backdrop-blur"
              >
                {{ t('tools.image.original') }}
              </span>
              <span
                class="pointer-events-none absolute top-2.5 right-2.5 rounded-full bg-primary/85 px-2.5 py-0.5 text-[11px] font-medium text-white backdrop-blur"
              >
                {{ t('tools.image.result') }}
              </span>
              <!-- 分割线与手柄 -->
              <div
                class="pointer-events-none absolute inset-y-0 z-10 w-0.5 bg-white shadow-[0_0_8px_rgba(0,0,0,0.45)]"
                :style="{ left: `${splitPercent}%` }"
              >
                <div
                  class="absolute top-1/2 left-1/2 flex size-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-white bg-primary text-white shadow-md"
                >
                  <MoveHorizontal class="size-4" />
                </div>
              </div>
            </div>

            <!-- 3. 仅结果模式 -->
            <img
              v-else-if="viewMode === 'result'"
              :src="activeItem.resultUrl || activeItem.originalUrl"
              :alt="t('tools.image.result')"
              class="max-h-[480px] max-w-full rounded-xl object-contain shadow-sm"
            />

            <!-- 4. 并排对比模式 -->
            <div v-else class="grid w-full grid-cols-1 gap-3 sm:grid-cols-2">
              <div class="flex flex-col items-center gap-1.5">
                <span class="text-xs font-medium text-muted-foreground">{{ t('tools.image.original') }}</span>
                <img
                  :src="activeItem.originalUrl"
                  :alt="t('tools.image.original')"
                  class="max-h-[380px] max-w-full rounded-xl border bg-background/40 object-contain shadow-xs"
                />
              </div>
              <div class="flex flex-col items-center gap-1.5">
                <span class="text-xs font-medium text-primary">{{ t('tools.image.result') }}</span>
                <img
                  :src="activeItem.resultUrl || activeItem.originalUrl"
                  :alt="t('tools.image.result')"
                  class="max-h-[380px] max-w-full rounded-xl border bg-background/40 object-contain shadow-xs"
                />
              </div>
            </div>
          </div>

          <!-- 体积对比统计条 -->
          <div class="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-muted/30 px-4 py-2.5 text-xs">
            <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span>
                <span class="text-muted-foreground">{{ t('tools.image.original') }}:</span>
                <strong class="ml-1 font-mono">{{ activeItem.width }}×{{ activeItem.height }}</strong>
                <span class="ml-1.5 font-mono text-muted-foreground">{{ formatFileSize(activeItem.originalSize) }}</span>
              </span>
              <span class="text-muted-foreground">→</span>
              <span v-if="activeItem.result">
                <span class="text-muted-foreground">{{ t('tools.image.result') }}:</span>
                <strong class="ml-1 font-mono">{{ activeItem.result.width }}×{{ activeItem.result.height }}</strong>
                <span class="ml-1.5 font-mono font-semibold text-foreground">
                  {{ formatFileSize(activeItem.result.size) }}
                </span>
                <Badge variant="outline" class="ml-1.5 uppercase">
                  {{ activeItem.result.format }}
                </Badge>
              </span>
            </div>

            <Badge
              v-if="activeItem.result"
              :variant="savingsPercent > 0 ? 'success' : savingsPercent < 0 ? 'outline' : 'secondary'"
              :class="savingsPercent < 0 ? 'border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400' : ''"
            >
              <template v-if="savingsPercent > 0">
                {{ t('tools.image.saved', { percent: savingsPercent }) }}
              </template>
              <template v-else-if="savingsPercent < 0">
                {{ t('tools.image.increased', { percent: Math.abs(savingsPercent) }) }}
              </template>
              <template v-else>
                {{ t('tools.image.sameSize') }}
              </template>
            </Badge>
          </div>

          <!-- 导出操作栏 -->
          <div class="flex flex-wrap items-center gap-2">
            <Button
              variant="candy"
              class="flex-1 sm:flex-none"
              :disabled="!activeItem.result"
              @click="downloadActiveImage"
            >
              <Download class="size-4" />
              <span>{{ t('tools.image.downloadOne') }}</span>
            </Button>
            <Button variant="outline" :disabled="!activeItem.result" @click="copyActiveAsPng">
              <Copy class="size-4" />
              <span>{{ t('tools.image.copyPng') }}</span>
            </Button>
            <Button variant="outline" :disabled="!activeItem.result" @click="copyActiveAsBase64">
              <Code2 class="size-4" />
              <span>{{ t('tools.image.copyBase64') }}</span>
            </Button>
            <Button variant="ghost" size="sm" class="ml-auto" @click="resetAllOptions">
              <RotateCcw class="size-3.5" />
              <span>{{ t('tools.image.resetAll') }}</span>
            </Button>
          </div>
        </Card>

        <!-- 右侧：参数控制面板 -->
        <Card class="p-4 sm:p-5 lg:col-span-5">
          <Tabs v-model="activeTab" class="w-full">
            <TabsList class="grid w-full grid-cols-4 h-auto p-1">
              <TabsTrigger value="convert" class="gap-1 px-1.5 py-2 text-xs">
                <Download class="size-3.5 hidden sm:inline" />
                <span>{{ t('tools.image.tabs.convert') }}</span>
              </TabsTrigger>
              <TabsTrigger value="resize" class="gap-1 px-1.5 py-2 text-xs">
                <Crop class="size-3.5 hidden sm:inline" />
                <span>{{ t('tools.image.tabs.resize') }}</span>
              </TabsTrigger>
              <TabsTrigger value="filter" class="gap-1 px-1.5 py-2 text-xs">
                <SlidersHorizontal class="size-3.5 hidden sm:inline" />
                <span>{{ t('tools.image.tabs.filter') }}</span>
              </TabsTrigger>
              <TabsTrigger value="watermark" class="gap-1 px-1.5 py-2 text-xs">
                <Stamp class="size-3.5 hidden sm:inline" />
                <span>{{ t('tools.image.tabs.watermark') }}</span>
              </TabsTrigger>
            </TabsList>

            <!-- Tab 1: 格式转换与压缩 -->
            <TabsContent value="convert" class="space-y-5 pt-2">
              <div class="space-y-2.5">
                <label class="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                  {{ t('tools.image.formatLabel') }}
                </label>
                <div class="grid grid-cols-5 gap-1.5">
                  <button
                    v-for="fmt in IMAGE_FORMATS"
                    :key="fmt"
                    type="button"
                    :class="[
                      'rounded-xl border py-2 text-xs font-semibold transition-all cursor-pointer',
                      activeItem.options.format === fmt
                        ? 'border-primary bg-primary text-primary-foreground shadow-xs'
                        : 'border-border bg-background hover:border-primary/40 hover:bg-accent',
                    ]"
                    @click="setFormat(fmt)"
                  >
                    {{ IMAGE_FORMAT_INFO[fmt].label }}
                  </button>
                </div>
                <p class="text-xs text-muted-foreground">
                  {{ t(`tools.image.formatHints.${activeItem.options.format}`) }}
                </p>
              </div>

              <!-- 快捷压缩方案 -->
              <div class="space-y-2.5">
                <label class="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                  {{ t('tools.image.compressPresetLabel') }}
                </label>
                <div class="grid grid-cols-2 gap-2">
                  <Button
                    v-for="preset in COMPRESSION_PRESETS"
                    :key="preset.id"
                    :variant="
                      activeItem.options.format === preset.format &&
                      activeItem.options.quality === preset.quality
                        ? 'default'
                        : 'outline'
                    "
                    size="sm"
                    class="justify-between"
                    @click="applyCompressionPreset(preset.id)"
                  >
                    <span>{{ t(`tools.image.presets.${preset.id}`) }}</span>
                    <span class="font-mono text-[11px] opacity-80">
                      {{ preset.format.toUpperCase() }} {{ preset.quality }}%
                    </span>
                  </Button>
                </div>
              </div>

              <!-- 质量滑块 -->
              <div v-if="currentFormatInfo.supportsQuality" class="space-y-2">
                <div class="flex items-center justify-between text-sm">
                  <label class="font-medium">{{ t('tools.image.qualityLabel') }}</label>
                  <span class="font-mono text-xs font-semibold text-primary">
                    {{ activeItem.options.quality }}%
                  </span>
                </div>
                <input
                  v-model.number="activeItem.options.quality"
                  type="range"
                  min="10"
                  max="100"
                  step="1"
                  class="candy-slider w-full"
                />
                <div class="flex justify-between text-[11px] text-muted-foreground">
                  <span>10%</span>
                  <span>50%</span>
                  <span>80%</span>
                  <span>100%</span>
                </div>
              </div>
              <div v-else class="rounded-xl border border-dashed bg-muted/30 p-3 text-xs text-muted-foreground">
                {{ t('tools.image.losslessHint') }}
              </div>

              <!-- ICO 尺寸选择 -->
              <div v-if="activeItem.options.format === 'ico'" class="space-y-2.5">
                <label class="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                  {{ t('tools.image.icoSizeLabel') }}
                </label>
                <div class="grid grid-cols-3 gap-2">
                  <button
                    v-for="size in ICO_SIZES"
                    :key="size"
                    type="button"
                    :class="[
                      'rounded-xl border py-1.5 font-mono text-xs font-medium transition-all cursor-pointer',
                      activeItem.options.icoSize === size
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'border-border bg-background hover:border-primary/40',
                    ]"
                    @click="activeItem.options.icoSize = size"
                  >
                    {{ size }}×{{ size }}
                  </button>
                </div>
              </div>

              <!-- 不支持透明格式时的背景填充色 -->
              <div v-if="!currentFormatInfo.supportsAlpha" class="space-y-2.5">
                <label class="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                  {{ t('tools.image.bgColorLabel') }}
                </label>
                <div class="flex flex-wrap items-center gap-2">
                  <button
                    v-for="color in QUICK_BG_COLORS"
                    :key="color"
                    type="button"
                    :class="[
                      'size-7 rounded-lg border transition-transform hover:scale-110 cursor-pointer',
                      activeItem.options.backgroundColor.toLowerCase() === color
                        ? 'ring-2 ring-primary ring-offset-2'
                        : 'border-border',
                    ]"
                    :style="{ backgroundColor: color }"
                    :aria-label="color"
                    @click="activeItem.options.backgroundColor = color"
                  />
                  <input
                    v-model="activeItem.options.backgroundColor"
                    type="color"
                    class="h-7 w-10 cursor-pointer rounded-lg border border-border bg-transparent p-0.5"
                  />
                </div>
              </div>
            </TabsContent>

            <!-- Tab 2: 尺寸、裁剪、旋转、圆角 -->
            <TabsContent value="resize" class="space-y-5 pt-2">
              <!-- 输出宽高 -->
              <div class="space-y-2.5">
                <div class="flex items-center justify-between">
                  <label class="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                    {{ t('tools.image.resizeLabel') }}
                  </label>
                  <button
                    type="button"
                    class="inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground cursor-pointer"
                    @click="activeItem.options.lockAspectRatio = !activeItem.options.lockAspectRatio"
                  >
                    <Lock v-if="activeItem.options.lockAspectRatio" class="size-3.5 text-primary" />
                    <Unlock v-else class="size-3.5" />
                    <span>{{ t('tools.image.lockRatio') }}</span>
                  </button>
                </div>

                <div class="grid grid-cols-11 items-center gap-2">
                  <div class="col-span-5 space-y-1">
                    <span class="text-[11px] text-muted-foreground">{{ t('tools.image.widthLabel') }}</span>
                    <Input
                      type="number"
                      min="0"
                      max="8192"
                      :model-value="activeItem.options.resizeWidth || ''"
                      :placeholder="String(activeItem.result?.width || activeItem.width)"
                      @update:model-value="onWidthInput"
                    />
                  </div>
                  <div class="col-span-1 flex justify-center pt-5 text-muted-foreground">
                    <Link2 v-if="activeItem.options.lockAspectRatio" class="size-3.5 text-primary" />
                    <span v-else class="text-xs">×</span>
                  </div>
                  <div class="col-span-5 space-y-1">
                    <span class="text-[11px] text-muted-foreground">{{ t('tools.image.heightLabel') }}</span>
                    <Input
                      type="number"
                      min="0"
                      max="8192"
                      :model-value="activeItem.options.resizeHeight || ''"
                      :placeholder="String(activeItem.result?.height || activeItem.height)"
                      @update:model-value="onHeightInput"
                    />
                  </div>
                </div>
              </div>

              <!-- 按比例缩放 -->
              <div class="space-y-2">
                <div class="flex items-center justify-between text-sm">
                  <label class="font-medium">{{ t('tools.image.scaleLabel') }}</label>
                  <span class="font-mono text-xs font-semibold text-primary">
                    {{ activeItem.options.scalePercent }}%
                  </span>
                </div>
                <input
                  :value="activeItem.options.scalePercent"
                  type="range"
                  min="10"
                  max="200"
                  step="5"
                  class="candy-slider w-full"
                  @input="onScaleChange(Number(($event.target as HTMLInputElement).value))"
                />
              </div>

              <!-- 快捷宽度 -->
              <div class="space-y-2">
                <div class="flex items-center justify-between">
                  <span class="text-xs text-muted-foreground">{{ t('tools.image.quickSizeLabel') }}</span>
                  <button
                    type="button"
                    class="text-xs text-primary hover:underline cursor-pointer"
                    @click="resetResize"
                  >
                    {{ t('tools.image.resetSize') }}
                  </button>
                </div>
                <div class="flex flex-wrap gap-1.5">
                  <Button
                    v-for="w in resizeQuickWidths"
                    :key="w"
                    variant="outline"
                    size="sm"
                    class="font-mono text-xs"
                    @click="applyQuickWidth(w)"
                  >
                    {{ w }}w
                  </Button>
                </div>
              </div>

              <!-- 裁剪控制 -->
              <div class="space-y-2 border-t pt-4">
                <div class="flex items-center justify-between">
                  <label class="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                    {{ t('tools.image.cropTitle') }}
                  </label>
                  <Button
                    v-if="activeItem.options.crop"
                    variant="ghost"
                    size="sm"
                    class="h-7 text-xs text-destructive hover:text-destructive"
                    @click="clearCrop"
                  >
                    {{ t('tools.image.clearCrop') }}
                  </Button>
                </div>
                <Button variant="outline" size="sm" class="w-full" @click="enterCropMode">
                  <Crop class="size-3.5" />
                  <span>{{ isCropMode ? t('tools.image.exitCrop') : t('tools.image.enterCrop') }}</span>
                </Button>
              </div>

              <!-- 旋转与翻转 -->
              <div class="space-y-3 border-t pt-4">
                <label class="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                  {{ t('tools.image.rotateFlipTitle') }}
                </label>
                <div class="grid grid-cols-5 gap-1.5">
                  <Button variant="outline" size="sm" :title="t('tools.image.rotateLeft')" @click="rotateBy(-90)">
                    <RotateCcw class="size-3.5" />
                  </Button>
                  <Button variant="outline" size="sm" :title="t('tools.image.rotateRight')" @click="rotateBy(90)">
                    <RotateCw class="size-3.5" />
                  </Button>
                  <Button variant="outline" size="sm" :title="t('tools.image.rotate180')" @click="rotateBy(180)">
                    <span class="font-mono text-[11px]">180°</span>
                  </Button>
                  <Button
                    :variant="activeItem.options.flipX ? 'default' : 'outline'"
                    size="sm"
                    :title="t('tools.image.flipH')"
                    @click="activeItem.options.flipX = !activeItem.options.flipX"
                  >
                    <FlipHorizontal class="size-3.5" />
                  </Button>
                  <Button
                    :variant="activeItem.options.flipY ? 'default' : 'outline'"
                    size="sm"
                    :title="t('tools.image.flipV')"
                    @click="activeItem.options.flipY = !activeItem.options.flipY"
                  >
                    <FlipVertical class="size-3.5" />
                  </Button>
                </div>

                <!-- 微调角度 -->
                <div class="space-y-1.5">
                  <div class="flex items-center justify-between text-xs">
                    <span class="text-muted-foreground">{{ t('tools.image.fineRotateLabel') }}</span>
                    <span class="font-mono font-semibold text-primary">{{ activeItem.options.fineRotateDeg }}°</span>
                  </div>
                  <input
                    v-model.number="activeItem.options.fineRotateDeg"
                    type="range"
                    min="-45"
                    max="45"
                    step="1"
                    class="candy-slider w-full"
                  />
                </div>
              </div>

              <!-- 圆角 -->
              <div class="space-y-2 border-t pt-4">
                <div class="flex items-center justify-between text-sm">
                  <label class="font-medium">{{ t('tools.image.radiusLabel') }}</label>
                  <span class="font-mono text-xs font-semibold text-primary">
                    {{ activeItem.options.borderRadiusPercent }}%
                  </span>
                </div>
                <input
                  v-model.number="activeItem.options.borderRadiusPercent"
                  type="range"
                  min="0"
                  max="50"
                  step="1"
                  class="candy-slider w-full"
                />
                <p class="text-[11px] text-muted-foreground">{{ t('tools.image.radiusHint') }}</p>
              </div>
            </TabsContent>

            <!-- Tab 3: 滤镜与调色 -->
            <TabsContent value="filter" class="space-y-4 pt-2">
              <div class="space-y-2">
                <div class="flex items-center justify-between">
                  <label class="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                    {{ t('tools.image.filterPresetLabel') }}
                  </label>
                  <button
                    type="button"
                    class="text-xs text-primary hover:underline cursor-pointer"
                    @click="resetFilters"
                  >
                    {{ t('tools.image.resetSection') }}
                  </button>
                </div>
                <div class="grid grid-cols-4 gap-1.5">
                  <button
                    v-for="preset in IMAGE_FILTER_PRESETS"
                    :key="preset.id"
                    type="button"
                    :class="[
                      'rounded-xl border py-1.5 text-xs font-medium transition-all cursor-pointer',
                      activeFilterPresetId === preset.id
                        ? 'border-primary bg-primary text-primary-foreground shadow-xs'
                        : 'border-border bg-background hover:border-primary/40',
                    ]"
                    @click="applyFilterPreset(preset)"
                  >
                    {{ t(`tools.image.filterPresets.${preset.id}`) }}
                  </button>
                </div>
              </div>

              <div class="space-y-3 border-t pt-3">
                <div class="space-y-1">
                  <div class="flex justify-between text-xs">
                    <span>{{ t('tools.image.filters.brightness') }}</span>
                    <span class="font-mono text-primary">{{ activeItem.options.brightness }}%</span>
                  </div>
                  <input v-model.number="activeItem.options.brightness" type="range" min="0" max="200" class="candy-slider w-full" />
                </div>

                <div class="space-y-1">
                  <div class="flex justify-between text-xs">
                    <span>{{ t('tools.image.filters.contrast') }}</span>
                    <span class="font-mono text-primary">{{ activeItem.options.contrast }}%</span>
                  </div>
                  <input v-model.number="activeItem.options.contrast" type="range" min="0" max="200" class="candy-slider w-full" />
                </div>

                <div class="space-y-1">
                  <div class="flex justify-between text-xs">
                    <span>{{ t('tools.image.filters.saturation') }}</span>
                    <span class="font-mono text-primary">{{ activeItem.options.saturation }}%</span>
                  </div>
                  <input v-model.number="activeItem.options.saturation" type="range" min="0" max="200" class="candy-slider w-full" />
                </div>

                <div class="space-y-1">
                  <div class="flex justify-between text-xs">
                    <span>{{ t('tools.image.filters.hue') }}</span>
                    <span class="font-mono text-primary">{{ activeItem.options.hue }}°</span>
                  </div>
                  <input v-model.number="activeItem.options.hue" type="range" min="-180" max="180" class="candy-slider w-full" />
                </div>

                <div class="space-y-1">
                  <div class="flex justify-between text-xs">
                    <span>{{ t('tools.image.filters.blur') }}</span>
                    <span class="font-mono text-primary">{{ activeItem.options.blur }}px</span>
                  </div>
                  <input v-model.number="activeItem.options.blur" type="range" min="0" max="20" step="0.5" class="candy-slider w-full" />
                </div>

                <div class="space-y-1">
                  <div class="flex justify-between text-xs">
                    <span>{{ t('tools.image.filters.grayscale') }}</span>
                    <span class="font-mono text-primary">{{ activeItem.options.grayscale }}%</span>
                  </div>
                  <input v-model.number="activeItem.options.grayscale" type="range" min="0" max="100" class="candy-slider w-full" />
                </div>

                <div class="space-y-1">
                  <div class="flex justify-between text-xs">
                    <span>{{ t('tools.image.filters.sepia') }}</span>
                    <span class="font-mono text-primary">{{ activeItem.options.sepia }}%</span>
                  </div>
                  <input v-model.number="activeItem.options.sepia" type="range" min="0" max="100" class="candy-slider w-full" />
                </div>

                <div class="space-y-1">
                  <div class="flex justify-between text-xs">
                    <span>{{ t('tools.image.filters.invert') }}</span>
                    <span class="font-mono text-primary">{{ activeItem.options.invert }}%</span>
                  </div>
                  <input v-model.number="activeItem.options.invert" type="range" min="0" max="100" class="candy-slider w-full" />
                </div>
              </div>
            </TabsContent>

            <!-- Tab 4: 水印与边框 -->
            <TabsContent value="watermark" class="space-y-5 pt-2">
              <!-- 水印配置 -->
              <div class="space-y-3">
                <div class="flex items-center justify-between">
                  <label class="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                    {{ t('tools.image.watermarkTitle') }}
                  </label>
                  <div class="flex items-center gap-2 text-xs">
                    <span>{{ t('tools.image.watermarkEnable') }}</span>
                    <Switch v-model="activeItem.options.watermarkEnabled" />
                  </div>
                </div>

                <div class="space-y-3" :class="!activeItem.options.watermarkEnabled && 'opacity-55'">
                  <div class="space-y-1">
                    <span class="text-xs text-muted-foreground">{{ t('tools.image.watermarkText') }}</span>
                    <Input
                      v-model="activeItem.options.watermarkText"
                      :placeholder="t('tools.image.watermarkPlaceholder')"
                    />
                  </div>

                  <div class="space-y-1.5">
                    <span class="text-xs text-muted-foreground">{{ t('tools.image.watermarkPosition') }}</span>
                    <div class="grid grid-cols-3 gap-1.5">
                      <button
                        v-for="pos in watermarkPositions"
                        :key="pos"
                        type="button"
                        :class="[
                          'rounded-lg border py-1.5 text-xs font-medium transition-all cursor-pointer',
                          activeItem.options.watermarkPosition === pos
                            ? 'border-primary bg-primary text-primary-foreground'
                            : 'border-border bg-background hover:border-primary/40',
                        ]"
                        @click="activeItem.options.watermarkPosition = pos"
                      >
                        {{ t(`tools.image.positions.${pos}`) }}
                      </button>
                    </div>
                  </div>

                  <div class="space-y-1">
                    <div class="flex justify-between text-xs">
                      <span>{{ t('tools.image.watermarkFontSize') }}</span>
                      <span class="font-mono text-primary">{{ activeItem.options.watermarkFontSize }}px</span>
                    </div>
                    <input
                      v-model.number="activeItem.options.watermarkFontSize"
                      type="range"
                      min="12"
                      max="120"
                      class="candy-slider w-full"
                    />
                  </div>

                  <div class="space-y-1">
                    <div class="flex justify-between text-xs">
                      <span>{{ t('tools.image.watermarkOpacity') }}</span>
                      <span class="font-mono text-primary">{{ activeItem.options.watermarkOpacity }}%</span>
                    </div>
                    <input
                      v-model.number="activeItem.options.watermarkOpacity"
                      type="range"
                      min="5"
                      max="100"
                      class="candy-slider w-full"
                    />
                  </div>

                  <div class="space-y-1">
                    <div class="flex justify-between text-xs">
                      <span>{{ t('tools.image.watermarkAngle') }}</span>
                      <span class="font-mono text-primary">{{ activeItem.options.watermarkAngle }}°</span>
                    </div>
                    <input
                      v-model.number="activeItem.options.watermarkAngle"
                      type="range"
                      min="-60"
                      max="60"
                      class="candy-slider w-full"
                    />
                  </div>

                  <div class="flex items-center justify-between">
                    <span class="text-xs text-muted-foreground">{{ t('tools.image.watermarkColor') }}</span>
                    <div class="flex items-center gap-2">
                      <button
                        v-for="c in ['#ffffff', '#000000', '#ec4899', '#06b6d4']"
                        :key="c"
                        type="button"
                        :class="[
                          'size-6 rounded-md border cursor-pointer',
                          activeItem.options.watermarkColor.toLowerCase() === c
                            ? 'ring-2 ring-primary ring-offset-1'
                            : 'border-border',
                        ]"
                        :style="{ backgroundColor: c }"
                        @click="activeItem.options.watermarkColor = c"
                      />
                      <input
                        v-model="activeItem.options.watermarkColor"
                        type="color"
                        class="h-6 w-9 cursor-pointer rounded-md border border-border bg-transparent p-0.5"
                      />
                    </div>
                  </div>
                </div>
              </div>

              <!-- 边框与留白 -->
              <div class="space-y-3 border-t pt-4">
                <label class="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                  {{ t('tools.image.borderTitle') }}
                </label>

                <div class="space-y-1">
                  <div class="flex justify-between text-xs">
                    <span>{{ t('tools.image.borderWidth') }}</span>
                    <span class="font-mono text-primary">{{ activeItem.options.borderWidth }}px</span>
                  </div>
                  <input
                    v-model.number="activeItem.options.borderWidth"
                    type="range"
                    min="0"
                    max="80"
                    class="candy-slider w-full"
                  />
                </div>

                <div class="space-y-1">
                  <div class="flex justify-between text-xs">
                    <span>{{ t('tools.image.borderPadding') }}</span>
                    <span class="font-mono text-primary">{{ activeItem.options.borderPadding }}px</span>
                  </div>
                  <input
                    v-model.number="activeItem.options.borderPadding"
                    type="range"
                    min="0"
                    max="120"
                    class="candy-slider w-full"
                  />
                </div>

                <div class="flex items-center justify-between">
                  <span class="text-xs text-muted-foreground">{{ t('tools.image.borderColor') }}</span>
                  <div class="flex items-center gap-2">
                    <button
                      v-for="c in QUICK_BG_COLORS.slice(0, 4)"
                      :key="c"
                      type="button"
                      :class="[
                        'size-6 rounded-md border cursor-pointer',
                        activeItem.options.borderColor.toLowerCase() === c
                          ? 'ring-2 ring-primary ring-offset-1'
                          : 'border-border',
                      ]"
                      :style="{ backgroundColor: c }"
                      @click="activeItem.options.borderColor = c"
                    />
                    <input
                      v-model="activeItem.options.borderColor"
                      type="color"
                      class="h-6 w-9 cursor-pointer rounded-md border border-border bg-transparent p-0.5"
                    />
                  </div>
                </div>
              </div>
            </TabsContent>
          </Tabs>
        </Card>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* 透明通道预览棋盘格背景 */
.image-checkerboard {
  background-color: color-mix(in oklch, var(--muted) 70%, transparent);
  background-image:
    linear-gradient(45deg, color-mix(in oklch, var(--foreground) 7%, transparent) 25%, transparent 25%),
    linear-gradient(-45deg, color-mix(in oklch, var(--foreground) 7%, transparent) 25%, transparent 25%),
    linear-gradient(45deg, transparent 75%, color-mix(in oklch, var(--foreground) 7%, transparent) 75%),
    linear-gradient(-45deg, transparent 75%, color-mix(in oklch, var(--foreground) 7%, transparent) 75%);
  background-size: 20px 20px;
  background-position: 0 0, 0 10px, 10px -10px, -10px 0;
}

/* 糖果风格滑块 */
.candy-slider {
  appearance: none;
  height: 6px;
  border-radius: 9999px;
  background: var(--muted);
  outline: none;
  cursor: pointer;
}

.candy-slider::-webkit-slider-thumb {
  appearance: none;
  width: 16px;
  height: 16px;
  border-radius: 9999px;
  background: var(--primary);
  border: 2px solid var(--background);
  box-shadow: 0 1px 4px rgb(0 0 0 / 0.25);
  transition: transform 0.15s ease;
}

.candy-slider::-webkit-slider-thumb:hover {
  transform: scale(1.15);
}

.candy-slider::-moz-range-thumb {
  width: 16px;
  height: 16px;
  border-radius: 9999px;
  background: var(--primary);
  border: 2px solid var(--background);
  box-shadow: 0 1px 4px rgb(0 0 0 / 0.25);
}
</style>
