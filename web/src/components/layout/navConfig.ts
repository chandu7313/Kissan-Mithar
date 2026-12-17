import {
  Activity,
  AudioLines,
  BarChart3,
  Bell,
  BookOpen,
  FileText,
  GraduationCap,
  Handshake,
  KeyRound,
  Landmark,
  MapPinned,
  PhoneCall,
  ShieldCheck,
  ShoppingCart,
  Sprout,
  Tractor,
  TreeDeciduous,
  UserCheck,
  Users,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

/** Presentation only — which items appear is decided by server-resolved permissions. */
export const NAV_ICONS: Record<string, LucideIcon> = {
  dashboard: BarChart3,
  farmers: Users,
  'farm-records': BookOpen,
  'district-ops': MapPinned,
  districts: Landmark,
  services: Sprout,
  requests: TreeDeciduous,
  consultations: PhoneCall,
  labour: UserCheck,
  machinery: Tractor,
  'agri-bazaar': ShoppingCart,
  collaborations: Handshake,
  finance: Landmark,
  notifications: Bell,
  reports: FileText,
  experts: GraduationCap,
  'access-control': KeyRound,
  staff: ShieldCheck,
  'voice-clips': AudioLines,
  system: Activity,
};

export const NAV_GROUPS: Array<{ label: string; ids: string[] }> = [
  { label: 'Overview', ids: ['dashboard'] },
  { label: 'Farmers & Advisory', ids: ['farmers', 'farm-records', 'district-ops', 'services', 'requests', 'consultations', 'experts'] },
  { label: 'Field Operations', ids: ['labour', 'machinery'] },
  { label: 'Markets & Partners', ids: ['agri-bazaar', 'collaborations'] },
  { label: 'Business', ids: ['finance', 'notifications', 'reports'] },
  { label: 'Administration', ids: ['districts', 'access-control', 'staff', 'voice-clips', 'system'] },
];

export const groupOf = (tabId: string) => NAV_GROUPS.find((g) => g.ids.includes(tabId))?.label ?? 'Workspace';
