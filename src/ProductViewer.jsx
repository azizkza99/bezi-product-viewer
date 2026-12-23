import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'

function disposeObject(object) {
  object.traverse((child) => {
    child.geometry?.dispose()
    if (Array.isArray(child.material)) {
      child.material.forEach((material) => material.dispose())
    } else {
      child.material?.dispose()
    }
  })
}

function supportsWebGL() {
  try {
    const canvas = document.createElement('canvas')
    return Boolean(canvas.getContext('webgl2') || canvas.getContext('webgl'))
  } catch {
    return false
  }
}

const FRAME_POST = 0.085
const TICK = 6
const LABEL_OFFSET = 18

function prefersReducedMotion() {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
}

// World-space geometry of the two drawn dimensions. The height dimension sits
// on the hinge side so the opening leaf never crosses it.
function dimensionGeometry(config) {
  const w = config.width / 100
  const h = config.height / 100
  const gap = config.exploded ? 0.18 : 0
  const outerX = w / 2 + FRAME_POST + gap
  const top = h + FRAME_POST + gap
  const side = config.opening === 'left' ? -1 : 1
  const widthY = top + 0.24
  const heightX = side * (outerX + 0.26)

  return {
    centre: [0, h / 2, 0],
    width: {
      a: [-w / 2, widthY, 0],
      b: [w / 2, widthY, 0],
      extA: [[-w / 2, top + 0.04, 0], [-w / 2, widthY + 0.06, 0]],
      extB: [[w / 2, top + 0.04, 0], [w / 2, widthY + 0.06, 0]],
    },
    height: {
      a: [heightX, 0, 0],
      b: [heightX, h, 0],
      extA: [[side * (outerX + 0.04), 0, 0], [heightX + side * 0.06, 0, 0]],
      extB: [[side * (outerX + 0.04), h, 0], [heightX + side * 0.06, h, 0]],
    },
  }
}

const projected = new THREE.Vector3()

function toScreen(point, camera, size) {
  projected.set(point[0], point[1], point[2]).project(camera)
  return [((projected.x + 1) / 2) * size.width, ((1 - projected.y) / 2) * size.height]
}

function setLine(element, a, b) {
  element.setAttribute('x1', a[0].toFixed(1))
  element.setAttribute('y1', a[1].toFixed(1))
  element.setAttribute('x2', b[0].toFixed(1))
  element.setAttribute('y2', b[1].toFixed(1))
}

function drawDimension(group, spec, centre, camera, size) {
  const a = toScreen(spec.a, camera, size)
  const b = toScreen(spec.b, camera, size)
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const length = Math.hypot(dx, dy) || 1
  const ux = dx / length
  const uy = dy / length

  setLine(group.line, a, b)
  setLine(group.extA, toScreen(spec.extA[0], camera, size), toScreen(spec.extA[1], camera, size))
  setLine(group.extB, toScreen(spec.extB[0], camera, size), toScreen(spec.extB[1], camera, size))

  // Architectural ticks: short strokes at 45 degrees to the dimension line.
  const tx = (ux - uy) * TICK * Math.SQRT1_2
  const ty = (ux + uy) * TICK * Math.SQRT1_2
  setLine(group.tickA, [a[0] - tx, a[1] - ty], [a[0] + tx, a[1] + ty])
  setLine(group.tickB, [b[0] - tx, b[1] - ty], [b[0] + tx, b[1] + ty])

  // Place the label on the side of the line facing away from the door.
  const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
  let nx = -uy
  let ny = ux
  if ((mid[0] - centre[0]) * nx + (mid[1] - centre[1]) * ny < 0) {
    nx = -nx
    ny = -ny
  }
  group.label.setAttribute('x', (mid[0] + nx * LABEL_OFFSET).toFixed(1))
  group.label.setAttribute('y', (mid[1] + ny * LABEL_OFFSET).toFixed(1))
}

function flashDimension(svg, name) {
  const group = svg?.querySelector(`[data-dim="${name}"]`)
  if (!group || prefersReducedMotion()) return
  group.animate([{ color: 'var(--brass)' }, { color: 'var(--ink)' }], {
    duration: 900,
    easing: 'ease-out',
  })
}

function collectParts(svg, name) {
  const group = svg.querySelector(`[data-dim="${name}"]`)
  const part = (key) => group.querySelector(`[data-part="${key}"]`)
  return {
    group,
    line: part('line'),
    extA: part('ext-a'),
    extB: part('ext-b'),
    tickA: part('tick-a'),
    tickB: part('tick-b'),
    label: part('label'),
  }
}

function DimensionGroup({ name, label }) {
  return (
    <g data-dim={name} className="dimension">
      <line data-part="ext-a" className="dimension-extension" pathLength="1" />
      <line data-part="ext-b" className="dimension-extension" pathLength="1" />
      <line data-part="line" className="dimension-line" pathLength="1" />
      <line data-part="tick-a" className="dimension-tick" pathLength="1" />
      <line data-part="tick-b" className="dimension-tick" pathLength="1" />
      <text data-part="label" className="dimension-label">
        {label}
      </text>
    </g>
  )
}

function createDoorModel(config) {
  const root = new THREE.Group()
  const width = config.width / 100
  const height = config.height / 100
  const framePost = FRAME_POST
  const frameDepth = 0.2
  const explodedDistance = config.exploded ? 0.18 : 0
  const frameMaterial = new THREE.MeshStandardMaterial({
    color: '#2b2e2c',
    roughness: 0.58,
    metalness: 0.22,
  })

  const addFramePart = (size, position) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), frameMaterial)
    mesh.position.set(...position)
    mesh.castShadow = true
    mesh.receiveShadow = true
    root.add(mesh)
  }

  addFramePart(
    [framePost, height + framePost, frameDepth],
    [-width / 2 - framePost / 2 - explodedDistance, height / 2, 0],
  )
  addFramePart(
    [framePost, height + framePost, frameDepth],
    [width / 2 + framePost / 2 + explodedDistance, height / 2, 0],
  )
  addFramePart(
    [width + framePost * 2, framePost, frameDepth],
    [0, height + framePost / 2 + explodedDistance, 0],
  )
  addFramePart([width + framePost * 2, 0.045, frameDepth], [0, 0.02, 0])

  const hingeOnLeft = config.opening === 'left'
  const hingeX = hingeOnLeft ? -width / 2 : width / 2
  const leafCenterX = hingeOnLeft ? width / 2 : -width / 2
  const openingDirection = hingeOnLeft ? -1 : 1
  const pivot = new THREE.Group()
  pivot.position.set(hingeX, 0, config.exploded ? 0.32 : 0.015)
  pivot.rotation.y = THREE.MathUtils.degToRad(
    config.angle * openingDirection,
  )
  root.add(pivot)

  const surfaceColor = new THREE.Color(config.finishColor)
  const leafMaterial = new THREE.MeshStandardMaterial({
    color: surfaceColor,
    roughness: config.finish === 'charcoal' ? 0.72 : 0.55,
    metalness: config.finish === 'charcoal' ? 0.12 : 0.02,
  })
  const leaf = new THREE.Mesh(
    new THREE.BoxGeometry(width, height, 0.1),
    leafMaterial,
  )
  leaf.position.set(leafCenterX, height / 2, 0)
  leaf.castShadow = true
  leaf.receiveShadow = true
  pivot.add(leaf)

  const panelColor = surfaceColor.clone().multiplyScalar(0.72)
  const panelMaterial = new THREE.MeshStandardMaterial({
    color: panelColor,
    roughness: 0.62,
  })
  const panelWidth = width * 0.68
  const panelHeight = height * 0.3
  const panelDepth = config.exploded ? 0.15 : 0.058

  for (const panelY of [height * 0.31, height * 0.69]) {
    const panel = new THREE.Mesh(
      new THREE.BoxGeometry(panelWidth, panelHeight, 0.022),
      panelMaterial,
    )
    panel.position.set(leafCenterX, panelY, panelDepth)
    panel.castShadow = true
    pivot.add(panel)
  }

  const hardwareMaterial = new THREE.MeshStandardMaterial({
    color: config.handleColor,
    roughness: 0.24,
    metalness: 0.88,
  })
  const handleX = leafCenterX + (hingeOnLeft ? width * 0.36 : -width * 0.36)
  const hardwareZ = config.exploded ? 0.32 : 0.075
  const rose = new THREE.Mesh(
    new THREE.CylinderGeometry(0.038, 0.038, 0.026, 24),
    hardwareMaterial,
  )
  rose.rotation.x = Math.PI / 2
  rose.position.set(handleX, height * 0.5, hardwareZ)
  rose.castShadow = true
  pivot.add(rose)

  const lever = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.016, 0.14, 4, 12),
    hardwareMaterial,
  )
  lever.rotation.z = Math.PI / 2
  lever.position.set(
    handleX + (hingeOnLeft ? -0.065 : 0.065),
    height * 0.5,
    hardwareZ + 0.03,
  )
  lever.castShadow = true
  pivot.add(lever)

  const hingeMaterial = new THREE.MeshStandardMaterial({
    color: '#8b9096',
    roughness: 0.35,
    metalness: 0.78,
  })
  for (const hingeY of [height * 0.18, height * 0.5, height * 0.82]) {
    const hinge = new THREE.Mesh(
      new THREE.BoxGeometry(0.025, 0.11, 0.035),
      hingeMaterial,
    )
    hinge.position.set(0, hingeY, config.exploded ? -0.12 : -0.06)
    hinge.castShadow = true
    pivot.add(hinge)
  }

  return root
}

export default function ProductViewer({ config, label, unavailableLabel, unit }) {
  const mountRef = useRef(null)
  const overlayRef = useRef(null)
  const configRef = useRef(config)
  const runtimeRef = useRef(null)
  const [isUnavailable, setIsUnavailable] = useState(false)

  useEffect(() => {
    const mount = mountRef.current
    if (!mount) return undefined

    if (!supportsWebGL()) {
      const fallbackFrame = window.requestAnimationFrame(() => {
        setIsUnavailable(true)
      })
      return () => window.cancelAnimationFrame(fallbackFrame)
    }

    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 100)
    camera.position.set(3.3, 2.3, 4.2)

    let renderer
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      })
    } catch {
      const fallbackFrame = window.requestAnimationFrame(() => {
        setIsUnavailable(true)
      })
      return () => window.cancelAnimationFrame(fallbackFrame)
    }
    // Keep the pixel budget predictable on high-density mobile displays.
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5))
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.12
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFShadowMap
    mount.appendChild(renderer.domElement)

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.dampingFactor = 0.055
    controls.target.set(0, 1.08, 0)
    controls.minDistance = 3.2
    controls.maxDistance = 7.5
    controls.maxPolarAngle = Math.PI * 0.52

    const hemisphere = new THREE.HemisphereLight('#ffffff', '#b7b2a6', 2.3)
    scene.add(hemisphere)

    const keyLight = new THREE.DirectionalLight('#fff6e8', 4.2)
    keyLight.position.set(3.5, 5.5, 4)
    keyLight.castShadow = true
    keyLight.shadow.mapSize.set(1024, 1024)
    keyLight.shadow.radius = 4
    scene.add(keyLight)

    const rimLight = new THREE.DirectionalLight('#dfe6f0', 1.3)
    rimLight.position.set(-4, 3, -3)
    scene.add(rimLight)

    // Only the shadow is drawn, so the door stands on the drafting sheet.
    const floorMaterial = new THREE.ShadowMaterial({ opacity: 0.16 })
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(4.5, 64),
      floorMaterial,
    )
    floor.rotation.x = -Math.PI / 2
    floor.position.y = -0.01
    floor.receiveShadow = true
    scene.add(floor)

    const modelRoot = new THREE.Group()
    scene.add(modelRoot)
    runtimeRef.current = { modelRoot }

    const size = { width: 1, height: 1 }
    const overlay = overlayRef.current
    const dimensions = overlay
      ? { width: collectParts(overlay, 'width'), height: collectParts(overlay, 'height') }
      : null

    const resize = () => {
      const width = Math.max(mount.clientWidth, 1)
      const height = Math.max(mount.clientHeight, 1)
      size.width = width
      size.height = height
      renderer.setSize(width, height, false)
      camera.aspect = width / height
      camera.updateProjectionMatrix()
    }
    const resizeObserver = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(resize)
      : null
    resizeObserver?.observe(mount)
    if (!resizeObserver) window.addEventListener('resize', resize)
    resize()

    const renderFrame = () => {
      controls.update()
      renderer.render(scene, camera)
      if (dimensions) {
        const geometry = dimensionGeometry(configRef.current)
        const centre = toScreen(geometry.centre, camera, size)
        drawDimension(dimensions.width, geometry.width, centre, camera, size)
        drawDimension(dimensions.height, geometry.height, centre, camera, size)
      }
    }
    renderer.setAnimationLoop(renderFrame)

    const visibilityObserver = typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver(([entry]) => {
          renderer.setAnimationLoop(entry.isIntersecting ? renderFrame : null)
        })
      : null
    visibilityObserver?.observe(mount)

    const handleContextLost = (event) => {
      event.preventDefault()
      renderer.setAnimationLoop(null)
      setIsUnavailable(true)
    }
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost)

    return () => {
      renderer.setAnimationLoop(null)
      resizeObserver?.disconnect()
      if (!resizeObserver) window.removeEventListener('resize', resize)
      visibilityObserver?.disconnect()
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost)
      controls.dispose()
      disposeObject(scene)
      scene.clear()
      renderer.dispose()
      renderer.domElement.remove()
      runtimeRef.current = null
    }
  }, [])

  useEffect(() => {
    configRef.current = config
    const runtime = runtimeRef.current
    if (!runtime) return

    for (const child of [...runtime.modelRoot.children]) {
      runtime.modelRoot.remove(child)
      disposeObject(child)
    }
    runtime.modelRoot.add(createDoorModel(config))
  }, [config])

  // A changed measurement briefly turns brass so the eye finds it.
  const lastSize = useRef({ width: config.width, height: config.height })
  useEffect(() => {
    const last = lastSize.current
    if (last.width !== config.width) flashDimension(overlayRef.current, 'width')
    if (last.height !== config.height) flashDimension(overlayRef.current, 'height')
    lastSize.current = { width: config.width, height: config.height }
  }, [config.width, config.height])

  if (isUnavailable) {
    return (
      <div className="viewer-canvas viewer-fallback" role="status">
        <span aria-hidden="true">3D</span>
        <p>{unavailableLabel}</p>
      </div>
    )
  }

  return (
    <div className="viewer-stage">
      <div
        ref={mountRef}
        className="viewer-canvas"
        role="img"
        aria-label={label}
      />
      <svg ref={overlayRef} className="dimension-overlay" aria-hidden="true">
        <DimensionGroup name="width" label={`${config.width} ${unit}`} />
        <DimensionGroup name="height" label={`${config.height} ${unit}`} />
      </svg>
    </div>
  )
}
