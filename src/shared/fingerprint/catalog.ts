import type { OsKind, ScreenSpec } from '../types'

export interface OsVersion {
  id: string
  label: string
  platformVersion: string
}

export const OS_VERSIONS: Record<OsKind, OsVersion[]> = {
  windows: [
    { id: '10.0.19045', label: 'Windows 10', platformVersion: '10.0.0' },
    { id: '10.0.22631', label: 'Windows 11', platformVersion: '15.0.0' },
    { id: '10.0.26100', label: 'Windows 11 24H2', platformVersion: '19.0.0' }
  ],
  'macos-intel': [
    { id: '14.7.2', label: 'macOS 14.7', platformVersion: '14.7.2' },
    { id: '15.7.1', label: 'macOS 15.7', platformVersion: '15.7.1' }
  ],
  'macos-arm': [
    { id: '15.7.1', label: 'macOS 15.7', platformVersion: '15.7.1' },
    { id: '26.3.0', label: 'macOS 26.3', platformVersion: '26.3.0' },
    { id: '27.1.0', label: 'macOS 27.1', platformVersion: '27.1.0' }
  ]
}

export const SCREENS: Record<OsKind, ScreenSpec[]> = {
  windows: [
    { id: '1920x1080@1', width: 1920, height: 1080, scale: 1 },
    { id: '1536x864@1.25', width: 1536, height: 864, scale: 1.25 },
    { id: '1366x768@1', width: 1366, height: 768, scale: 1 },
    { id: '2560x1440@1', width: 2560, height: 1440, scale: 1 },
    { id: '1600x900@1', width: 1600, height: 900, scale: 1 }
  ],
  'macos-intel': [
    { id: '1440x900@2', width: 1440, height: 900, scale: 2 },
    { id: '1680x1050@2', width: 1680, height: 1050, scale: 2 },
    { id: '1920x1080@1', width: 1920, height: 1080, scale: 1 }
  ],
  'macos-arm': [
    { id: '1512x982@2', width: 1512, height: 982, scale: 2 },
    { id: '1728x1117@2', width: 1728, height: 1117, scale: 2 },
    { id: '1440x900@2', width: 1440, height: 900, scale: 2 },
    { id: '1280x800@2', width: 1280, height: 800, scale: 2 }
  ]
}

export interface WebGlPair {
  vendor: string
  renderer: string
}

export const WEBGL: Record<OsKind, WebGlPair[]> = {
  windows: [
    {
      vendor: 'Google Inc. (NVIDIA)',
      renderer: 'ANGLE (NVIDIA, NVIDIA GeForce GTX 1650 Direct3D11 vs_5_0 ps_5_0, D3D11)'
    },
    {
      vendor: 'Google Inc. (NVIDIA)',
      renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)'
    },
    {
      vendor: 'Google Inc. (AMD)',
      renderer: 'ANGLE (AMD, AMD Radeon RX 580 Direct3D11 vs_5_0 ps_5_0, D3D11)'
    },
    {
      vendor: 'Google Inc. (Intel)',
      renderer: 'ANGLE (Intel, Intel(R) UHD Graphics 630 Direct3D11 vs_5_0 ps_5_0, D3D11)'
    }
  ],
  'macos-intel': [
    {
      vendor: 'Google Inc. (Intel)',
      renderer: 'ANGLE (Intel Inc., Intel(R) Iris(TM) Plus Graphics, OpenGL 4.1)'
    },
    {
      vendor: 'Google Inc. (Intel)',
      renderer: 'ANGLE (Intel Inc., Intel(R) UHD Graphics 630, OpenGL 4.1)'
    }
  ],
  'macos-arm': [
    {
      vendor: 'Google Inc. (Apple)',
      renderer: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M1, Unspecified Version)'
    },
    {
      vendor: 'Google Inc. (Apple)',
      renderer: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)'
    },
    {
      vendor: 'Google Inc. (Apple)',
      renderer: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M3, Unspecified Version)'
    }
  ]
}

export const FONTS: Record<OsKind, string[]> = {
  windows: [
    'Arial',
    'Calibri',
    'Cambria',
    'Candara',
    'Comic Sans MS',
    'Consolas',
    'Constantia',
    'Corbel',
    'Courier New',
    'Georgia',
    'Impact',
    'Segoe UI',
    'Tahoma',
    'Times New Roman',
    'Trebuchet MS',
    'Verdana'
  ],
  'macos-intel': [
    'Arial',
    'Avenir',
    'Courier New',
    'Geneva',
    'Georgia',
    'Helvetica',
    'Helvetica Neue',
    'Lucida Grande',
    'Menlo',
    'Monaco',
    'Times',
    'Times New Roman',
    'Trebuchet MS',
    'Verdana'
  ],
  'macos-arm': [
    'Arial',
    'Avenir',
    'Avenir Next',
    'Courier New',
    'Geneva',
    'Georgia',
    'Helvetica',
    'Helvetica Neue',
    'Menlo',
    'Monaco',
    'SF Pro',
    'Times',
    'Times New Roman',
    'Verdana'
  ]
}

export const CORES: Record<OsKind, number[]> = {
  windows: [4, 8, 12, 16],
  'macos-intel': [4, 8, 12],
  'macos-arm': [8, 10, 12]
}

export const RAM_GB: Record<OsKind, number[]> = {
  windows: [8, 16, 32],
  'macos-intel': [8, 16],
  'macos-arm': [8, 16, 24, 32]
}

export function chromeDeviceMemory(ramGb: number): number {
  const buckets = [0.25, 0.5, 1, 2, 4, 8]
  const capped = Math.min(Math.max(ramGb, buckets[0]), 8)
  let pick = buckets[0]
  for (const bucket of buckets) {
    if (bucket <= capped) pick = bucket
  }
  return pick
}
