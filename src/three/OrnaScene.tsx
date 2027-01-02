import { CameraControls, ContactShadows } from '@react-three/drei'
import { Canvas } from '@react-three/fiber'
import { Suspense, useCallback, useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import type { Part } from '../data/parts'
import { CarModel } from './CarModel'

type Props = {
  parts: Part[]
  explode: number
  subExplode: number
  selectedId: string | null
  subId: string | null
  onSelect: (id: string | null) => void
  lite: boolean // מכשיר חלש או נייד: בלי צללים ורזולוציה נמוכה יותר
  resetSignal: number // משתנה בכל לחיצה על "הרכב השלם"
}

const HOME: [number, number, number] = [3.0, 1.6, 3.3]
const HOME_VIEW = new THREE.Vector3(3, 1.15, 3.3).normalize()
// מבט מלפנים ומהצד, שרואים בו את כל חלקי המתלה
const SUB_VIEW = new THREE.Vector3(1.1, 0.75, 1.5).normalize()

// מופיע רק כשכל המודלים נטענו, ואז המצלמה מתמקמת לפי הגודל האמיתי
function Loaded({ onLoaded }: { onLoaded: (v: boolean) => void }) {
  useEffect(() => onLoaded(true), [onLoaded])
  return null
}

// מקרב את המצלמה כך שכל התיבה נכנסת למסך, גם במסך צר
function lookAtBox(c: CameraControls, box: THREE.Box3, dir: THREE.Vector3, margin: number) {
  const cam = c.camera as THREE.PerspectiveCamera
  const mid = box.getCenter(new THREE.Vector3())
  const back = dir.clone()
  const right = new THREE.Vector3(0, 1, 0).cross(back).normalize()
  const up = back.clone().cross(right)
  const tanV = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2))
  const tanH = tanV * cam.aspect
  let dist = 0
  for (let i = 0; i < 8; i++) {
    const p = new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).sub(mid)
    dist = Math.max(dist, p.dot(back) + Math.max(Math.abs(p.dot(right)) / tanH, Math.abs(p.dot(up)) / tanV))
  }
  const eye = mid.clone().addScaledVector(back, dist * margin)
  c.setLookAt(eye.x, eye.y, eye.z, mid.x, mid.y, mid.z, true)
}

export default function OrnaScene({ parts, explode, subExplode, selectedId, subId, onSelect, lite, resetSignal }: Props) {
  // כשיש מודלים אמיתיים מציגים רק אותם; אחרת את המודל הזמני
  const realModels = parts.some((p) => p.model)
  const shown = realModels ? parts.filter((p) => p.model) : parts
  const selectedPart = parts.find((p) => p.id === selectedId)
  const sceneSelected = realModels && selectedPart?.sharedModel ? selectedPart.sharedModel : selectedId
  const controls = useRef<CameraControls>(null)
  const [loaded, setLoaded] = useState(false)
  const objects = useRef(new Map<string, THREE.Object3D>())

  const register = useCallback((id: string, obj: THREE.Object3D | null) => {
    if (obj) objects.current.set(id, obj)
    else objects.current.delete(id)
  }, [])

  // מעבר מצלמה לרכיב שנבחר. מחכים קצת כדי שהרכיב יגיע למקומו במצב הפירוק.
  useEffect(() => {
    const c = controls.current
    if (!c) return
    const timer = setTimeout(() => {
      const at = (id: string, move: Part['explode'], amount: number) => {
        // התיבה במקום שאליו הרכיב מגיע בסוף הפירוק, ולא במקום שבו הוא נמצא עכשיו
        const o = objects.current.get(id)
        if (!o) return new THREE.Box3()
        return new THREE.Box3().setFromObject(o).translate(new THREE.Vector3(...move).multiplyScalar(amount).sub(o.position))
      }
      const subs = selectedPart?.subs
      const box = new THREE.Box3()
      if (subs) {
        for (const s of subs) if (!subId || s.id === subId) box.union(at(s.id, s.explode, subExplode))
        if (!box.isEmpty()) lookAtBox(c, box, SUB_VIEW, subId ? 1.5 : 1.02)
        return
      }
      for (const p of shown) if (!sceneSelected || p.id === sceneSelected) box.union(at(p.id, p.explode, explode))
      if (!box.isEmpty()) lookAtBox(c, box, HOME_VIEW, sceneSelected ? 1.2 : 0.95)
    }, 450)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sceneSelected, subId, explode, subExplode, resetSignal, loaded])

  return (
    <Canvas
      dpr={lite ? [1, 1.25] : [1, 2]}
      gl={{ antialias: !lite, powerPreference: lite ? 'low-power' : 'high-performance' }}
      camera={{ position: [HOME[0], HOME[1], HOME[2]], fov: 40, near: 0.05, far: 100 }}
      onPointerMissed={() => onSelect(null)}
      aria-label="מודל תלת-ממדי של אורנע 2. השתמשו ברשימת הרכיבים כדי לבחור רכיב."
      role="img"
    >
      <color attach="background" args={['#e9f8f0']} />
      <hemisphereLight args={['#ffffff', '#9fb8ab', 1.1]} />
      <directionalLight position={[4, 6, 3]} intensity={1.6} />
      <directionalLight position={[-4, 3, -3]} intensity={0.5} />

      <Suspense fallback={null}>
        <CarModel parts={shown} explode={explode} subExplode={subExplode} selectedId={sceneSelected} subId={subId} onSelect={onSelect} register={register} />
        <Loaded onLoaded={setLoaded} />
      </Suspense>

      {!lite && <ContactShadows position={[0, -0.001, 0]} opacity={0.35} scale={10} blur={2.4} far={2} />}
      <gridHelper args={[12, 24, '#b5d6c5', '#d3eadf']} position={[0, -0.002, 0]} />

      <CameraControls ref={controls} minDistance={0.6} maxDistance={12} maxPolarAngle={Math.PI / 2 - 0.05} makeDefault />
    </Canvas>
  )
}
