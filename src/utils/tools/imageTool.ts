/**
 * 图片处理工具核心模块
 * 纯前端浏览器运行，支持格式转换（WebP/JPEG/PNG/BMP/ICO）、压缩、缩放、裁剪、
 * 旋转翻转、圆角、滤镜调色、文字水印、边框以及批量 ZIP 打包。
 */

/** 支持的输出图片格式 */
export type ImageOutputFormat = 'webp' | 'jpeg' | 'png' | 'bmp' | 'ico'

/** 水印位置 */
export type WatermarkPosition =
  | 'tile'
  | 'bottom-right'
  | 'bottom-left'
  | 'top-right'
  | 'top-left'
  | 'center'

/** 归一化裁剪区域（取值范围 0 ~ 1） */
export interface CropRect {
  x: number
  y: number
  width: number
  height: number
}

/** 图片格式元信息 */
export interface ImageFormatInfo {
  id: ImageOutputFormat
  label: string
  mime: string
  ext: string
  supportsQuality: boolean
  supportsAlpha: boolean
}

/** 图片滤镜预设定义 */
export interface ImageFilterPreset {
  id: string
  values: {
    brightness: number
    contrast: number
    saturation: number
    hue: number
    blur: number
    grayscale: number
    sepia: number
    invert: number
  }
}

/** 压缩预设定义 */
export interface CompressionPreset {
  id: 'tiny' | 'balanced' | 'hd' | 'lossless'
  format: ImageOutputFormat
  quality: number
}

/** 图片处理完整参数 */
export interface ImageProcessOptions {
  /** 输出格式 */
  format: ImageOutputFormat
  /** 压缩质量 (1 - 100)，对 JPEG/WebP 生效 */
  quality: number
  /** 不支持透明通道格式（JPEG/BMP）或填充背景时的颜色 */
  backgroundColor: string
  /** ICO 输出边长（像素） */
  icoSize: number
  /** 输出目标宽度（0 表示保持原始/缩放比例） */
  resizeWidth: number
  /** 输出目标高度（0 表示保持原始/缩放比例） */
  resizeHeight: number
  /** 是否锁定宽高比 */
  lockAspectRatio: boolean
  /** 百分比缩放（10 - 200），当宽高为 0 时生效或联动计算 */
  scalePercent: number
  /** 归一化裁剪区域（null 表示不裁剪） */
  crop: CropRect | null
  /** 90 度倍数旋转角度（0, 90, 180, 270） */
  rotateDeg: number
  /** 微调旋转角度（-45 ~ 45） */
  fineRotateDeg: number
  /** 水平翻转 */
  flipX: boolean
  /** 垂直翻转 */
  flipY: boolean
  /** 圆角百分比（0 ~ 50） */
  borderRadiusPercent: number
  /** 亮度百分比（0 ~ 200，默认 100） */
  brightness: number
  /** 对比度百分比（0 ~ 200，默认 100） */
  contrast: number
  /** 饱和度百分比（0 ~ 200，默认 100） */
  saturation: number
  /** 色相旋转（-180 ~ 180） */
  hue: number
  /** 模糊半径像素（0 ~ 20） */
  blur: number
  /** 灰度百分比（0 ~ 100） */
  grayscale: number
  /** 复古棕褐色百分比（0 ~ 100） */
  sepia: number
  /** 反色百分比（0 ~ 100） */
  invert: number
  /** 是否启用文字水印 */
  watermarkEnabled: boolean
  /** 水印文字 */
  watermarkText: string
  /** 水印位置 */
  watermarkPosition: WatermarkPosition
  /** 水印字号（px） */
  watermarkFontSize: number
  /** 水印颜色 */
  watermarkColor: string
  /** 水印不透明度（0 ~ 100） */
  watermarkOpacity: number
  /** 水印旋转角度（-90 ~ 90） */
  watermarkAngle: number
  /** 边框宽度（px） */
  borderWidth: number
  /** 内边距（px） */
  borderPadding: number
  /** 边框颜色 */
  borderColor: string
}

/** 图片处理输出结果 */
export interface ImageProcessResult {
  blob: Blob
  width: number
  height: number
  size: number
  mime: string
  format: ImageOutputFormat
}

/** 支持的输出格式清单 */
export const IMAGE_FORMAT_INFO: Record<ImageOutputFormat, ImageFormatInfo> = {
  webp: {
    id: 'webp',
    label: 'WebP',
    mime: 'image/webp',
    ext: 'webp',
    supportsQuality: true,
    supportsAlpha: true,
  },
  jpeg: {
    id: 'jpeg',
    label: 'JPEG',
    mime: 'image/jpeg',
    ext: 'jpg',
    supportsQuality: true,
    supportsAlpha: false,
  },
  png: {
    id: 'png',
    label: 'PNG',
    mime: 'image/png',
    ext: 'png',
    supportsQuality: false,
    supportsAlpha: true,
  },
  bmp: {
    id: 'bmp',
    label: 'BMP',
    mime: 'image/bmp',
    ext: 'bmp',
    supportsQuality: false,
    supportsAlpha: false,
  },
  ico: {
    id: 'ico',
    label: 'ICO',
    mime: 'image/x-icon',
    ext: 'ico',
    supportsQuality: false,
    supportsAlpha: true,
  },
}

export const IMAGE_FORMATS: ImageOutputFormat[] = ['webp', 'jpeg', 'png', 'bmp', 'ico']

export const ICO_SIZES = [16, 32, 48, 64, 128, 256] as const

export const COMPRESSION_PRESETS: CompressionPreset[] = [
  { id: 'tiny', format: 'webp', quality: 55 },
  { id: 'balanced', format: 'webp', quality: 80 },
  { id: 'hd', format: 'jpeg', quality: 92 },
  { id: 'lossless', format: 'png', quality: 100 },
]

export const CROP_ASPECT_PRESETS = [
  { id: 'free', ratio: 0 },
  { id: '1:1', ratio: 1 },
  { id: '4:3', ratio: 4 / 3 },
  { id: '16:9', ratio: 16 / 9 },
  { id: '3:4', ratio: 3 / 4 },
  { id: '9:16', ratio: 9 / 16 },
  { id: '2:1', ratio: 2 },
] as const

export const IMAGE_FILTER_PRESETS: ImageFilterPreset[] = [
  {
    id: 'none',
    values: { brightness: 100, contrast: 100, saturation: 100, hue: 0, blur: 0, grayscale: 0, sepia: 0, invert: 0 },
  },
  {
    id: 'grayscale',
    values: { brightness: 102, contrast: 108, saturation: 100, hue: 0, blur: 0, grayscale: 100, sepia: 0, invert: 0 },
  },
  {
    id: 'sepia',
    values: { brightness: 102, contrast: 96, saturation: 90, hue: 0, blur: 0, grayscale: 0, sepia: 85, invert: 0 },
  },
  {
    id: 'warm',
    values: { brightness: 105, contrast: 104, saturation: 120, hue: -10, blur: 0, grayscale: 0, sepia: 18, invert: 0 },
  },
  {
    id: 'cool',
    values: { brightness: 102, contrast: 106, saturation: 105, hue: 18, blur: 0, grayscale: 0, sepia: 0, invert: 0 },
  },
  {
    id: 'vivid',
    values: { brightness: 104, contrast: 118, saturation: 145, hue: 0, blur: 0, grayscale: 0, sepia: 0, invert: 0 },
  },
  {
    id: 'drama',
    values: { brightness: 95, contrast: 138, saturation: 80, hue: 0, blur: 0, grayscale: 20, sepia: 0, invert: 0 },
  },
  {
    id: 'invert',
    values: { brightness: 100, contrast: 100, saturation: 100, hue: 0, blur: 0, grayscale: 0, sepia: 0, invert: 100 },
  },
]

export const QUICK_BG_COLORS = ['#ffffff', '#000000', '#f4f4f5', '#fdf2f8', '#ecfeff', '#fef9c3'] as const

/**
 * 创建默认图片处理参数
 */
export function createDefaultImageOptions(): ImageProcessOptions {
  return {
    format: 'webp',
    quality: 80,
    backgroundColor: '#ffffff',
    icoSize: 64,
    resizeWidth: 0,
    resizeHeight: 0,
    lockAspectRatio: true,
    scalePercent: 100,
    crop: null,
    rotateDeg: 0,
    fineRotateDeg: 0,
    flipX: false,
    flipY: false,
    borderRadiusPercent: 0,
    brightness: 100,
    contrast: 100,
    saturation: 100,
    hue: 0,
    blur: 0,
    grayscale: 0,
    sepia: 0,
    invert: 0,
    watermarkEnabled: false,
    watermarkText: 'Candy Tool',
    watermarkPosition: 'tile',
    watermarkFontSize: 28,
    watermarkColor: '#ffffff',
    watermarkOpacity: 35,
    watermarkAngle: -25,
    borderWidth: 0,
    borderPadding: 0,
    borderColor: '#ffffff',
  }
}

/**
 * 格式化文件字节数为易读字符串
 */
export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  let value = bytes
  let idx = 0
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024
    idx += 1
  }
  const decimals = idx === 0 ? 0 : value >= 100 ? 0 : value >= 10 ? 1 : 2
  return `${value.toFixed(decimals)} ${units[idx]}`
}

/**
 * 计算压缩节省百分比（正数表示变小，负数表示变大）
 */
export function computeSavingsPercent(originalBytes: number, outputBytes: number): number {
  if (originalBytes <= 0) return 0
  return Number((((originalBytes - outputBytes) / originalBytes) * 100).toFixed(1))
}

/**
 * 根据原文件名和目标格式生成输出文件名
 */
export function buildOutputFileName(
  originalName: string,
  format: ImageOutputFormat,
  suffix = '-candy',
): string {
  const base = originalName.replace(/\.[^.]+$/, '').trim() || 'image'
  const ext = IMAGE_FORMAT_INFO[format].ext
  return `${base}${suffix}.${ext}`
}

/**
 * 钳制裁剪区域到 [0, 1] 范围内，确保最小宽高
 */
export function clampCropRect(rect: CropRect, minSize = 0.04): CropRect {
  const width = Math.max(minSize, Math.min(1, rect.width))
  const height = Math.max(minSize, Math.min(1, rect.height))
  const x = Math.max(0, Math.min(1 - width, rect.x))
  const y = Math.max(0, Math.min(1 - height, rect.y))
  return {
    x: Number(x.toFixed(4)),
    y: Number(y.toFixed(4)),
    width: Number(width.toFixed(4)),
    height: Number(height.toFixed(4)),
  }
}

/**
 * 根据目标宽高比计算居中归一化裁剪区域
 */
export function computeAspectCropRect(
  imageWidth: number,
  imageHeight: number,
  aspectRatio: number,
): CropRect {
  if (imageWidth <= 0 || imageHeight <= 0 || aspectRatio <= 0) {
    return { x: 0.05, y: 0.05, width: 0.9, height: 0.9 }
  }
  const imgRatio = imageWidth / imageHeight
  if (imgRatio > aspectRatio) {
    const height = 0.9
    const width = (height * imageHeight * aspectRatio) / imageWidth
    return clampCropRect({
      x: (1 - width) / 2,
      y: (1 - height) / 2,
      width,
      height,
    })
  }
  const width = 0.9
  const height = (width * imageWidth) / aspectRatio / imageHeight
  return clampCropRect({
    x: (1 - width) / 2,
    y: (1 - height) / 2,
    width,
    height,
  })
}

/**
 * 计算应用裁剪、旋转、缩放后的目标像素尺寸
 */
export function computeTargetDimensions(
  srcWidth: number,
  srcHeight: number,
  options: Pick<
    ImageProcessOptions,
    'crop' | 'rotateDeg' | 'resizeWidth' | 'resizeHeight' | 'scalePercent' | 'format' | 'icoSize'
  >,
): { width: number; height: number; cropPx: { x: number; y: number; w: number; h: number } } {
  const safeW = Math.max(1, Math.round(srcWidth))
  const safeH = Math.max(1, Math.round(srcHeight))

  const crop = options.crop ? clampCropRect(options.crop) : { x: 0, y: 0, width: 1, height: 1 }
  const cropX = Math.round(crop.x * safeW)
  const cropY = Math.round(crop.y * safeH)
  const cropW = Math.max(1, Math.min(safeW - cropX, Math.round(crop.width * safeW)))
  const cropH = Math.max(1, Math.min(safeH - cropY, Math.round(crop.height * safeH)))

  const normalizedRotate = ((options.rotateDeg % 360) + 360) % 360
  const rotated90 = normalizedRotate === 90 || normalizedRotate === 270
  const baseW = rotated90 ? cropH : cropW
  const baseH = rotated90 ? cropW : cropH

  if (options.format === 'ico') {
    const size = Math.max(16, Math.min(256, Math.round(options.icoSize || 64)))
    return {
      width: size,
      height: size,
      cropPx: { x: cropX, y: cropY, w: cropW, h: cropH },
    }
  }

  let outW = baseW
  let outH = baseH

  if (options.resizeWidth > 0 && options.resizeHeight > 0) {
    outW = Math.round(options.resizeWidth)
    outH = Math.round(options.resizeHeight)
  } else if (options.resizeWidth > 0) {
    outW = Math.round(options.resizeWidth)
    outH = Math.max(1, Math.round((baseH * outW) / baseW))
  } else if (options.resizeHeight > 0) {
    outH = Math.round(options.resizeHeight)
    outW = Math.max(1, Math.round((baseW * outH) / baseH))
  } else if (options.scalePercent > 0 && options.scalePercent !== 100) {
    const scale = options.scalePercent / 100
    outW = Math.max(1, Math.round(baseW * scale))
    outH = Math.max(1, Math.round(baseH * scale))
  }

  return {
    width: Math.max(1, Math.min(8192, outW)),
    height: Math.max(1, Math.min(8192, outH)),
    cropPx: { x: cropX, y: cropY, w: cropW, h: cropH },
  }
}

/**
 * 构建 Canvas ctx.filter 兼容的 CSS 滤镜字符串
 */
export function buildCssFilterString(
  options: Pick<
    ImageProcessOptions,
    'brightness' | 'contrast' | 'saturation' | 'hue' | 'blur' | 'grayscale' | 'sepia' | 'invert'
  >,
): string {
  const parts: string[] = []
  if (options.brightness !== 100) parts.push(`brightness(${options.brightness}%)`)
  if (options.contrast !== 100) parts.push(`contrast(${options.contrast}%)`)
  if (options.saturation !== 100) parts.push(`saturate(${options.saturation}%)`)
  if (options.hue !== 0) parts.push(`hue-rotate(${options.hue}deg)`)
  if (options.blur > 0) parts.push(`blur(${options.blur}px)`)
  if (options.grayscale > 0) parts.push(`grayscale(${options.grayscale}%)`)
  if (options.sepia > 0) parts.push(`sepia(${options.sepia}%)`)
  if (options.invert > 0) parts.push(`invert(${options.invert}%)`)
  return parts.length > 0 ? parts.join(' ') : 'none'
}

/**
 * 将 ImageData 编码为无压缩 24-bit BMP 二进制字节
 */
export function encodeBmpFromImageData(imageData: {
  width: number
  height: number
  data: Uint8ClampedArray
}): Uint8Array {
  const { width, height, data } = imageData
  const rowSize = Math.floor((24 * width + 31) / 32) * 4
  const pixelArraySize = rowSize * height
  const fileSize = 54 + pixelArraySize
  const buffer = new ArrayBuffer(fileSize)
  const view = new DataView(buffer)
  const out = new Uint8Array(buffer)

  // BITMAPFILEHEADER (14 bytes)
  out[0] = 0x42 // 'B'
  out[1] = 0x4d // 'M'
  view.setUint32(2, fileSize, true)
  view.setUint32(6, 0, true)
  view.setUint32(10, 54, true)

  // BITMAPINFOHEADER (40 bytes)
  view.setUint32(14, 40, true)
  view.setInt32(18, width, true)
  view.setInt32(22, height, true) // positive => bottom-up
  view.setUint16(26, 1, true) // color planes
  view.setUint16(28, 24, true) // bpp
  view.setUint32(30, 0, true) // BI_RGB
  view.setUint32(34, pixelArraySize, true)
  view.setInt32(38, 2835, true) // ~72 DPI
  view.setInt32(42, 2835, true)
  view.setUint32(46, 0, true)
  view.setUint32(50, 0, true)

  // BGR bottom-up rows
  for (let y = 0; y < height; y += 1) {
    const srcY = height - 1 - y
    const rowOffset = 54 + y * rowSize
    for (let x = 0; x < width; x += 1) {
      const srcIdx = (srcY * width + x) * 4
      const dstIdx = rowOffset + x * 3
      out[dstIdx] = data[srcIdx + 2] // B
      out[dstIdx + 1] = data[srcIdx + 1] // G
      out[dstIdx + 2] = data[srcIdx] // R
    }
  }

  return out
}

/**
 * 将 PNG 字节封装为标准单图 ICO 容器（现代浏览器与操作系统均支持 PNG-in-ICO）
 */
export function buildIcoFromPngBytes(pngBytes: Uint8Array, width: number, height: number): Uint8Array {
  const headerSize = 6
  const entrySize = 16
  const offset = headerSize + entrySize
  const result = new Uint8Array(offset + pngBytes.length)
  const view = new DataView(result.buffer)

  // ICONDIR
  view.setUint16(0, 0, true) // reserved
  view.setUint16(2, 1, true) // type: 1 = icon
  view.setUint16(4, 1, true) // count: 1 image

  // ICONDIRENTRY (0 表示 256px)
  result[6] = width >= 256 ? 0 : Math.max(1, width)
  result[7] = height >= 256 ? 0 : Math.max(1, height)
  result[8] = 0 // color palette
  result[9] = 0 // reserved
  view.setUint16(10, 1, true) // color planes
  view.setUint16(12, 32, true) // bits per pixel
  view.setUint32(14, pngBytes.length, true)
  view.setUint32(18, offset, true)

  result.set(pngBytes, offset)
  return result
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i += 1) {
    let c = i
    for (let j = 0; j < 8; j += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    table[i] = c >>> 0
  }
  return table
})()

function computeCrc32(bytes: Uint8Array): number {
  let crc = 0xffffffff
  for (let i = 0; i < bytes.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

/**
 * 纯前端构建无压缩 STORE 模式 ZIP 压缩包（零外部依赖，适合打包已压缩的图片）
 */
export function buildZipArchive(files: Array<{ name: string; data: Uint8Array }>): Uint8Array {
  const encoder = new TextEncoder()
  const localParts: Uint8Array[] = []
  const centralParts: Uint8Array[] = []
  let offset = 0

  for (const file of files) {
    const nameBytes = encoder.encode(file.name)
    const crc = computeCrc32(file.data)
    const size = file.data.length

    // Local file header
    const localHeader = new Uint8Array(30 + nameBytes.length)
    const lv = new DataView(localHeader.buffer)
    lv.setUint32(0, 0x04034b50, true)
    lv.setUint16(4, 20, true) // version needed
    lv.setUint16(6, 0x0800, true) // UTF-8 flag
    lv.setUint16(8, 0, true) // compression: STORE
    lv.setUint16(10, 0, true) // mod time
    lv.setUint16(12, 0x5421, true) // mod date
    lv.setUint32(14, crc, true)
    lv.setUint32(18, size, true)
    lv.setUint32(22, size, true)
    lv.setUint16(26, nameBytes.length, true)
    lv.setUint16(28, 0, true)
    localHeader.set(nameBytes, 30)

    localParts.push(localHeader, file.data)

    // Central directory header
    const centralHeader = new Uint8Array(46 + nameBytes.length)
    const cv = new DataView(centralHeader.buffer)
    cv.setUint32(0, 0x02014b50, true)
    cv.setUint16(4, 20, true)
    cv.setUint16(6, 20, true)
    cv.setUint16(8, 0x0800, true)
    cv.setUint16(10, 0, true)
    cv.setUint16(12, 0, true)
    cv.setUint16(14, 0x5421, true)
    cv.setUint32(16, crc, true)
    cv.setUint32(20, size, true)
    cv.setUint32(24, size, true)
    cv.setUint16(28, nameBytes.length, true)
    cv.setUint16(30, 0, true)
    cv.setUint16(32, 0, true)
    cv.setUint16(34, 0, true)
    cv.setUint16(36, 0, true)
    cv.setUint32(38, 0, true)
    cv.setUint32(42, offset, true)
    centralHeader.set(nameBytes, 46)

    centralParts.push(centralHeader)
    offset += localHeader.length + file.data.length
  }

  const centralSize = centralParts.reduce((sum, p) => sum + p.length, 0)
  const eocd = new Uint8Array(22)
  const ev = new DataView(eocd.buffer)
  ev.setUint32(0, 0x06054b50, true)
  ev.setUint16(4, 0, true)
  ev.setUint16(6, 0, true)
  ev.setUint16(8, files.length, true)
  ev.setUint16(10, files.length, true)
  ev.setUint32(12, centralSize, true)
  ev.setUint32(16, offset, true)
  ev.setUint16(20, 0, true)

  const totalSize = offset + centralSize + eocd.length
  const out = new Uint8Array(totalSize)
  let cursor = 0
  for (const part of localParts) {
    out.set(part, cursor)
    cursor += part.length
  }
  for (const part of centralParts) {
    out.set(part, cursor)
    cursor += part.length
  }
  out.set(eocd, cursor)
  return out
}

/** 绘制圆角矩形路径 */
function traceRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
) {
  const r = Math.max(0, Math.min(radius, w / 2, h / 2))
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

/** 在 Canvas 上绘制文字水印 */
function drawWatermark(
  ctx: CanvasRenderingContext2D,
  canvasWidth: number,
  canvasHeight: number,
  options: ImageProcessOptions,
) {
  const text = options.watermarkText.trim()
  if (!options.watermarkEnabled || !text) return

  const fontSize = Math.max(10, Math.min(200, options.watermarkFontSize))
  const alpha = Math.max(0, Math.min(1, options.watermarkOpacity / 100))
  const angleRad = (options.watermarkAngle * Math.PI) / 180

  ctx.save()
  ctx.font = `600 ${fontSize}px Inter, "PingFang SC", "Microsoft YaHei", sans-serif`
  ctx.fillStyle = options.watermarkColor
  ctx.globalAlpha = alpha
  ctx.textBaseline = 'middle'

  const metrics = ctx.measureText(text)
  const textW = metrics.width
  const pad = Math.max(16, fontSize * 0.9)

  if (options.watermarkPosition === 'tile') {
    ctx.textAlign = 'center'
    const stepX = Math.max(textW + fontSize * 2.5, fontSize * 5)
    const stepY = Math.max(fontSize * 3.8, 90)
    const diag = Math.hypot(canvasWidth, canvasHeight)
    ctx.translate(canvasWidth / 2, canvasHeight / 2)
    ctx.rotate(angleRad)
    for (let y = -diag; y <= diag; y += stepY) {
      for (let x = -diag; x <= diag; x += stepX) {
        const offsetX = Math.round(y / stepY) % 2 === 0 ? 0 : stepX / 2
        ctx.fillText(text, x + offsetX, y)
      }
    }
  } else {
    let cx = canvasWidth / 2
    let cy = canvasHeight / 2
    ctx.textAlign = 'center'

    if (options.watermarkPosition === 'bottom-right') {
      cx = canvasWidth - pad - textW / 2
      cy = canvasHeight - pad
    } else if (options.watermarkPosition === 'bottom-left') {
      cx = pad + textW / 2
      cy = canvasHeight - pad
    } else if (options.watermarkPosition === 'top-right') {
      cx = canvasWidth - pad - textW / 2
      cy = pad
    } else if (options.watermarkPosition === 'top-left') {
      cx = pad + textW / 2
      cy = pad
    }

    ctx.translate(cx, cy)
    ctx.rotate(angleRad)
    ctx.fillText(text, 0, 0)
  }

  ctx.restore()
}

/** 将 Canvas 导出为指定格式 Blob */
function canvasToBlob(canvas: HTMLCanvasElement, mime: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob)
        else reject(new Error('IMAGE_EXPORT_FAILED'))
      },
      mime,
      quality,
    )
  })
}

/** 从 Blob 加载 HTMLImageElement */
export function loadImageFromBlob(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob)
    const img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(url)
      resolve(img)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('IMAGE_LOAD_FAILED'))
    }
    img.src = url
  })
}

/** 将 Blob 转换为 Base64 Data URL */
export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(new Error('DATA_URL_FAILED'))
    reader.readAsDataURL(blob)
  })
}

/**
 * 执行完整图片处理流水线并返回结果 Blob 与元数据
 */
export async function processImageToBlob(
  source: HTMLImageElement,
  options: ImageProcessOptions,
): Promise<ImageProcessResult> {
  const srcW = source.naturalWidth || source.width
  const srcH = source.naturalHeight || source.height

  const { width: contentW, height: contentH, cropPx } = computeTargetDimensions(srcW, srcH, options)
  const formatInfo = IMAGE_FORMAT_INFO[options.format]

  const borderW = options.format === 'ico' ? 0 : Math.max(0, Math.round(options.borderWidth))
  const pad = options.format === 'ico' ? 0 : Math.max(0, Math.round(options.borderPadding))
  const frameInset = borderW + pad
  const canvasW = contentW + frameInset * 2
  const canvasH = contentH + frameInset * 2

  const canvas = document.createElement('canvas')
  canvas.width = canvasW
  canvas.height = canvasH
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('CANVAS_CONTEXT_FAILED')

  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'

  // 非透明格式先铺底色；有边框或内边距时也填充边框背景
  if (!formatInfo.supportsAlpha) {
    ctx.fillStyle = options.backgroundColor || '#ffffff'
    ctx.fillRect(0, 0, canvasW, canvasH)
  }

  const radius =
    options.borderRadiusPercent > 0
      ? (Math.min(canvasW, canvasH) * Math.min(50, options.borderRadiusPercent)) / 100
      : 0

  ctx.save()
  if (radius > 0) {
    traceRoundedRect(ctx, 0, 0, canvasW, canvasH, radius)
    ctx.clip()
  }

  // 绘制外边框 / 内边距背景
  if (frameInset > 0) {
    ctx.fillStyle = options.borderColor || '#ffffff'
    ctx.fillRect(0, 0, canvasW, canvasH)
  }

  // 内容区域裁剪（确保圆角与内边距准确）
  const innerRadius = Math.max(0, radius - frameInset)
  ctx.save()
  if (innerRadius > 0 || frameInset > 0) {
    traceRoundedRect(ctx, frameInset, frameInset, contentW, contentH, innerRadius)
    ctx.clip()
  }

  // 非透明格式下内容区默认底色
  if (!formatInfo.supportsAlpha) {
    ctx.fillStyle = options.backgroundColor || '#ffffff'
    ctx.fillRect(frameInset, frameInset, contentW, contentH)
  }

  // 应用旋转 / 翻转 / 微调角度
  const totalAngleDeg = options.rotateDeg + options.fineRotateDeg
  const totalRad = (totalAngleDeg * Math.PI) / 180
  const normalized90 = ((options.rotateDeg % 360) + 360) % 360
  const isSwapped = normalized90 === 90 || normalized90 === 270
  const drawW = isSwapped ? contentH : contentW
  const drawH = isSwapped ? contentW : contentH

  ctx.translate(frameInset + contentW / 2, frameInset + contentH / 2)
  if (totalRad !== 0) ctx.rotate(totalRad)
  if (options.flipX || options.flipY) {
    ctx.scale(options.flipX ? -1 : 1, options.flipY ? -1 : 1)
  }

  // 微调旋转时轻微放大以避免四角露出空白
  if (options.fineRotateDeg !== 0) {
    const absRad = (Math.abs(options.fineRotateDeg) * Math.PI) / 180
    const zoom = Math.cos(absRad) + Math.sin(absRad) * Math.max(drawW / drawH, drawH / drawW)
    ctx.scale(zoom, zoom)
  }

  // 应用 CSS 滤镜
  ctx.filter = buildCssFilterString(options)
  ctx.drawImage(
    source,
    cropPx.x,
    cropPx.y,
    cropPx.w,
    cropPx.h,
    -drawW / 2,
    -drawH / 2,
    drawW,
    drawH,
  )
  ctx.filter = 'none'
  ctx.restore()

  // 水印绘制在最终画面上
  if (options.format !== 'ico') {
    drawWatermark(ctx, canvasW, canvasH, options)
  }

  ctx.restore()

  // 导出为目标格式
  if (options.format === 'bmp') {
    const imgData = ctx.getImageData(0, 0, canvasW, canvasH)
    const bmpBytes = encodeBmpFromImageData(imgData)
    const blob = new Blob([bmpBytes.buffer as ArrayBuffer], { type: 'image/bmp' })
    return {
      blob,
      width: canvasW,
      height: canvasH,
      size: blob.size,
      mime: 'image/bmp',
      format: 'bmp',
    }
  }

  if (options.format === 'ico') {
    const pngBlob = await canvasToBlob(canvas, 'image/png')
    const pngBytes = new Uint8Array(await pngBlob.arrayBuffer())
    const icoBytes = buildIcoFromPngBytes(pngBytes, canvasW, canvasH)
    const blob = new Blob([icoBytes.buffer as ArrayBuffer], { type: 'image/x-icon' })
    return {
      blob,
      width: canvasW,
      height: canvasH,
      size: blob.size,
      mime: 'image/x-icon',
      format: 'ico',
    }
  }

  const quality = formatInfo.supportsQuality ? Math.max(0.01, Math.min(1, options.quality / 100)) : undefined
  const blob = await canvasToBlob(canvas, formatInfo.mime, quality)
  return {
    blob,
    width: canvasW,
    height: canvasH,
    size: blob.size,
    mime: blob.type || formatInfo.mime,
    format: options.format,
  }
}

/**
 * 本地生成一张糖果风格示例图片，方便用户无素材直接体验全部功能
 */
export async function generateSampleImageFile(): Promise<File> {
  const width = 1280
  const height = 800
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('CANVAS_CONTEXT_FAILED')

  // 渐变天空背景
  const bg = ctx.createLinearGradient(0, 0, width, height)
  bg.addColorStop(0, '#ec4899')
  bg.addColorStop(0.45, '#8b5cf6')
  bg.addColorStop(1, '#06b6d4')
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, width, height)

  // 柔光装饰圆球
  const orbs = [
    { x: 240, y: 200, r: 210, color: 'rgba(255, 255, 255, 0.22)' },
    { x: 1020, y: 180, r: 170, color: 'rgba(253, 224, 71, 0.35)' },
    { x: 860, y: 620, r: 260, color: 'rgba(34, 211, 238, 0.28)' },
    { x: 340, y: 660, r: 190, color: 'rgba(244, 114, 182, 0.35)' },
  ]
  for (const orb of orbs) {
    const grad = ctx.createRadialGradient(orb.x - orb.r * 0.2, orb.y - orb.r * 0.2, 10, orb.x, orb.y, orb.r)
    grad.addColorStop(0, orb.color)
    grad.addColorStop(1, 'rgba(255, 255, 255, 0)')
    ctx.fillStyle = grad
    ctx.beginPath()
    ctx.arc(orb.x, orb.y, orb.r, 0, Math.PI * 2)
    ctx.fill()
  }

  // 玻璃质感卡片
  ctx.save()
  traceRoundedRect(ctx, 220, 200, 840, 400, 48)
  ctx.fillStyle = 'rgba(255, 255, 255, 0.18)'
  ctx.fill()
  ctx.lineWidth = 2
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)'
  ctx.stroke()
  ctx.restore()

  // 色彩条带（便于观察调色与压缩效果）
  const swatches = ['#f43f5e', '#f59e0b', '#10b981', '#06b6d4', '#6366f1', '#d946ef']
  swatches.forEach((c, i) => {
    ctx.fillStyle = c
    traceRoundedRect(ctx, 416 + i * 76, 486, 60, 28, 14)
    ctx.fill()
  })

  // 标题文案
  ctx.fillStyle = '#ffffff'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = '800 84px Inter, "PingFang SC", sans-serif'
  ctx.fillText('Candy Image Lab', width / 2, 345)
  ctx.font = '500 30px Inter, "PingFang SC", sans-serif'
  ctx.fillStyle = 'rgba(255, 255, 255, 0.9)'
  ctx.fillText('1280 × 800  ·  Convert · Compress · Crop · Filter · Watermark', width / 2, 426)

  const blob = await canvasToBlob(canvas, 'image/png')
  return new File([blob], 'candy-sample.png', { type: 'image/png' })
}
