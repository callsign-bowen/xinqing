import type { ChatMood } from './companionMotion'
import type { LunarOverviewMode, OverviewPoint } from './lunarBaseOverview'
import type { LunarFootprintMarker, LunarGroundFootprint } from '../../web/kernel/api'
import type { WorkbenchBook } from './lunarWorkbench'

export type LunarSize = { width: number; height: number; ratio: number; reducedMotion: boolean }
export type LunarPointer = {
  type: string; pointerId: number; clientX: number; clientY: number;
  isPrimary: boolean; button: number; pointerType: string;
}
export type LunarCommand =
  | { type: 'init'; canvas: OffscreenCanvas; size: LunarSize }
  | { type: 'confirm-frame'; token: number }
  | { type: 'resize'; size: LunarSize }
  | { type: 'active'; active: boolean }
  | { type: 'pointer'; pointer: LunarPointer }
  | { type: 'key'; key: string }
  | { type: 'focus-workbench'; item: 'calendar' | WorkbenchBook }
  | { type: 'rocket-projection'; active: boolean }
  | { type: 'exploration' | 'following'; active: boolean }
  | { type: 'base-overview'; mode: LunarOverviewMode | null }
  | { type: 'base-zoom'; amount: number; from?: OverviewPoint; to?: OverviewPoint }
  | { type: 'footprint-capture'; requestId: string }
  | { type: 'footprint-markers'; markers: LunarFootprintMarker[] }
  | { type: 'footprint-ground-markers'; markers: LunarGroundFootprint[] }
  | { type: 'mood'; mood: ChatMood }
  | { type: 'reset' | 'greet' | 'reply' | 'leave' | 'close-diary' | 'approach-guide' | 'enter-base' | 'exit-base' }

export type LunarEvent = { type: string; detail?: unknown }
