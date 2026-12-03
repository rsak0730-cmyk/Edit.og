/**
 * useArtAccents — samples a track's artwork and returns three accent masses
 * for the renderer scene.
 *
 * The artwork is drawn to a tiny offscreen canvas and three points are read
 * (warm, cool, deep). The result feeds `blendAccents` in `appearance.ts`, which
 * mixes the cover colour into the theme's aurora at ~40% for light themes so a
 * saturated cover cannot wash the page behind ink. Returns null while loading
 * or on failure, in which case the theme's own accents are used.
 */

import { useEffect, useState } from 'react'
import type { AccentColors } from '../graphics/engine/OpticalEngine'

function sampleArtwork(src: string): Promise<AccentColors | null> {
  return new Promise((resolve) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      try {
        const size = 16
        const canvas = document.createElement('canvas')
        canvas.width = size
        canvas.height = size
        const ctx = canvas.getContext('2d', { willReadFrequently: true })
        if (!ctx) return resolve(null)
        ctx.drawImage(img, 0, 0, size, size)
        const read = (x: number, y: number): [number, number, number] => {
          const { data } = ctx.getImageData(x, y, 1, 1)
          return [data[0] / 255, data[1] / 255, data[2] / 255]
        }
        // Three representative samples: warm, cool, deep.
        resolve({
          a: read(Math.floor(size * 0.25), Math.floor(size * 0.3)),
          b: read(Math.floor(size * 0.75), Math.floor(size * 0.7)),
          c: read(Math.floor(size * 0.5), Math.floor(size * 0.85)),
        })
      } catch {
        resolve(null)
      }
    }
    img.onerror = () => resolve(null)
    img.src = src
  })
}

export function useArtAccents(src: string | undefined | null): AccentColors | null {
  const [accents, setAccents] = useState<AccentColors | null>(null)

  useEffect(() => {
    let active = true
    if (!src) {
      setAccents(null)
      return
    }
    sampleArtwork(src).then((result) => {
      if (active) setAccents(result)
    })
    return () => {
      active = false
    }
  }, [src])

  return accents
}
