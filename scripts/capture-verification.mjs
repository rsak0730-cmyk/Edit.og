/**
 * Visual verification capture harness for the SONORA optical glass engine.
 *
 * Runs the app in a real (headless) Chromium with software WebGL (SwiftShader),
 * captures the requested screens, records a short demonstration video, and
 * reports WebGL2 status, console errors, and an FPS sample.
 *
 * PREREQUISITE: install a browser first (network permitting):
 *   npx playwright install chromium
 *
 * RUN (with the dev server running):
 *   node scripts/capture-verification.mjs
 *   VERIFY_URL=http://localhost:5174 node scripts/capture-verification.mjs
 *
 * Output is written to ./verification-shots/.
 */

import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

const URL = process.env.VERIFY_URL || 'http://localhost:5174'
const OUT = resolve('verification-shots')
mkdirSync(OUT, { recursive: true })

// Headless Chromium needs SwiftShader for software WebGL2.
const browser = await chromium.launch({
  headless: true,
  args: [
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
    '--enable-webgl',
    '--no-sandbox',
  ],
})

const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 1,
  recordVideo: { dir: OUT, size: { width: 1440, height: 900 } },
})

const page = await context.newPage()

const consoleErrors = []
const pageErrors = []
page.on('console', (msg) => {
  if (msg.type() === 'error') consoleErrors.push(msg.text())
})
page.on('pageerror', (err) => pageErrors.push(err.message))

const report = { url: URL, steps: [], webgl2: null, fps: null, consoleErrors, pageErrors }

async function shot(name) {
  await page.screenshot({ path: resolve(OUT, `${name}.png`) })
  report.steps.push({ name, ok: true })
  console.log(`  ✓ captured ${name}.png`)
}

console.log(`Loading ${URL} ...`)
await page.goto(URL, { waitUntil: 'networkidle', timeout: 30000 })
await page.waitForTimeout(1500) // let the engine render a few frames

// --- WebGL2 + engine status ---
report.webgl2 = await page.evaluate(() => {
  const c = document.createElement('canvas')
  const gl = c.getContext('webgl2')
  const noWebgl = document.documentElement.classList.contains('no-webgl')
  const canvas = document.querySelector('.glass-engine')
  return {
    webgl2Context: !!gl,
    version: gl ? gl.getParameter(gl.VERSION) : null,
    renderer: gl ? gl.getParameter(gl.RENDERER) : null,
    engineCanvasPresent: !!canvas,
    engineCanvasW: canvas ? canvas.width : 0,
    engineCanvasH: canvas ? canvas.height : 0,
    noWebglFallbackClass: noWebgl,
  }
})

// --- FPS sample (1.5s of rAF) ---
report.fps = await page.evaluate(
  () =>
    new Promise((resolve) => {
      let frames = 0
      const start = performance.now()
      const tick = () => {
        frames++
        if (performance.now() - start < 1500) requestAnimationFrame(tick)
        else resolve(Math.round((frames / ((performance.now() - start) / 1000)) * 10) / 10)
      }
      requestAnimationFrame(tick)
    }),
)

// 1. Home screen (full)
console.log('Capturing Home screen...')
await shot('01-home-full')

// 2. Home hero glass surface (close-up)
await page.locator('.hero-panel').first().screenshot({ path: resolve(OUT, '02-home-hero-glass.png') })
console.log('  ✓ captured 02-home-hero-glass.png')

// 3. Floating navigation dock (close-up) + hover to trigger liquid distortion
console.log('Capturing floating dock...')
const dock = page.locator('.floating-dock')
await dock.screenshot({ path: resolve(OUT, '03-dock.png') })
console.log('  ✓ captured 03-dock.png')
// Hover across dock items to exercise liquid/pointer effects
const dockItems = dock.locator('button')
const count = await dockItems.count()
for (let i = 0; i < count; i++) {
  await dockItems.nth(i).hover()
  await page.waitForTimeout(120)
}
await shot('03b-dock-hover')

// 4. Explore screen
console.log('Capturing Explore screen...')
await page.locator('.floating-dock button[aria-label="Explore"]').click()
await page.waitForTimeout(800)
await shot('04-explore')

// 5. Library screen
console.log('Capturing Library screen...')
await page.locator('.floating-dock button[aria-label="Library"]').click()
await page.waitForTimeout(800)
await shot('05-library')

// 6. Full-screen music player
console.log('Capturing full-screen player...')
// Go Home, play a track, then open the player
await page.locator('.floating-dock button[aria-label="Home"]').click()
await page.waitForTimeout(400)
await page.locator('.card-play').first().click()
await page.waitForTimeout(500)
await page.locator('.mini-player .mini-track').click()
await page.waitForTimeout(1200)
await shot('06-player-full')
// Player art wrap (glass) close-up
await page.locator('.player-art-wrap').first().screenshot({ path: resolve(OUT, '06b-player-glass.png') })
console.log('  ✓ captured 06b-player-glass.png')

// 7. Demonstration: move pointer over glass surfaces to show liquid distortion
console.log('Recording optical-effects demonstration (pointer sweep)...')
await page.locator('.floating-dock button[aria-label="Home"]').click()
await page.waitForTimeout(300)
const hero = page.locator('.hero-panel')
const heroBox = await hero.boundingBox()
if (heroBox) {
  for (let x = heroBox.x + 40; x < heroBox.x + heroBox.width - 40; x += 30) {
    await page.mouse.move(x, heroBox.y + heroBox.height / 2)
    await page.waitForTimeout(60)
  }
}
await shot('07-demo-sweep')

// Save the video
const video = await page.video()
if (video) {
  await video.saveAs(resolve(OUT, '08-optical-effects-demo.webm'))
  console.log('  ✓ saved 08-optical-effects-demo.webm')
}

await browser.close()

console.log('\n================ VERIFICATION REPORT ================')
console.log(JSON.stringify(report, null, 2))
console.log(`\nScreenshots + video saved to: ${OUT}/`)
