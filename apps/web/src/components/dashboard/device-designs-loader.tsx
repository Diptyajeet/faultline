'use client'
import dynamic from 'next/dynamic'

export const DeviceDesignsLoader = dynamic(() => import('./device-designs'), { ssr: false, loading: () => <p role="status" className="text-soft">Loading your designs…</p> })
