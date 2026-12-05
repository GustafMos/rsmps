import type { ComponentType } from 'react';
import { isDesktop } from '../../io/desktop';
import type { IconName } from '../components/Icon';
import type { AppCtx } from '../store/context';
import { AiSection } from './sections/AiSection';
import { AppearanceSection } from './sections/AppearanceSection';
import { AudioSection } from './sections/AudioSection';
import { GeneralSection } from './sections/GeneralSection';
import { KeyboardSection } from './sections/KeyboardSection';
import { NewProjectsSection } from './sections/NewProjectsSection';
import { PerformanceSection } from './sections/PerformanceSection';
import { PhoneNetworkSection, hasPhoneNetworkRows } from './sections/PhoneNetworkSection';
import { StreamingSection } from './sections/StreamingSection';
import { VideoSection } from './sections/VideoSection';
import { VirtualOutSection } from './sections/VirtualOutSection';

export interface SettingsSection {
  /** Stable name, also what `openSettings(ed, id)` takes. */
  id: string;
  /** The plain-words name in the list. */
  title: string;
  icon: IconName;
  /** The form. Build it from `Section` and `Row` (sections/ui.tsx); it reads and writes through the module that owns each preference. */
  component: ComponentType;
  /** Leave the section out where it would be empty (for example desktop-only settings in the web version). */
  show?: (app: AppCtx) => boolean;
}

/**
 * The sections of the Settings page, in order. To add a section from another feature, add ONE line here
 * (`{ id: 'mine', title: 'My feature', icon: 'gear', component: MySection }`); the page, the phone list and the search pick it up.
 */
export const SETTINGS_SECTIONS: readonly SettingsSection[] = [
  { id: 'general', title: 'General', icon: 'gear', component: GeneralSection },
  { id: 'appearance', title: 'Appearance', icon: 'palette', component: AppearanceSection },
  { id: 'audio', title: 'Sound', icon: 'volume', component: AudioSection },
  { id: 'video', title: 'Camera & display', icon: 'camera', component: VideoSection },
  { id: 'new-projects', title: 'New projects', icon: 'plus', component: NewProjectsSection },
  { id: 'performance', title: 'Performance', icon: 'monitor', component: PerformanceSection },
  { id: 'streaming', title: 'Going live', icon: 'video', component: StreamingSection, show: () => isDesktop() },
  { id: 'virtual', title: 'Virtual camera & mic', icon: 'camera', component: VirtualOutSection, show: () => isDesktop() },
  { id: 'phone', title: 'Phone & network', icon: 'plug', component: PhoneNetworkSection, show: (app) => isDesktop() || hasPhoneNetworkRows(app) },
  { id: 'ai', title: 'AI assistant', icon: 'cube', component: AiSection },
  { id: 'keyboard', title: 'Keyboard & add-ons', icon: 'keyboard', component: KeyboardSection },
];

export const visibleSections = (app: AppCtx): SettingsSection[] => SETTINGS_SECTIONS.filter((s) => !s.show || s.show(app));
