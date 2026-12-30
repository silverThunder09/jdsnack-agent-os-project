import type { Locator } from '@playwright/test'

/** 글자색과 실제로 뒤에 보이는 배경색의 대비. 배경이 투명하면 부모로 올라가며 찾는다. */
export function textContrast(locator: Locator): Promise<number> {
  return locator.evaluate((element) => {
    const context = document.createElement('canvas').getContext('2d')!
    const pixel = (color: string) => {
      context.clearRect(0, 0, 1, 1)
      context.fillStyle = color
      context.fillRect(0, 0, 1, 1)
      return [...context.getImageData(0, 0, 1, 1).data]
    }
    const luminance = (rgb: number[]) => {
      const [r, g, b] = rgb.map((value) => {
        const channel = value / 255
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    let background = [255, 255, 255]
    for (let current: Element | null = element; current; current = current.parentElement) {
      const color = pixel(getComputedStyle(current).backgroundColor)
      if (color[3] === 255) { background = color; break }
    }
    const values = [luminance(pixel(getComputedStyle(element).color)), luminance(background)]
    return (Math.max(...values) + 0.05) / (Math.min(...values) + 0.05)
  })
}
