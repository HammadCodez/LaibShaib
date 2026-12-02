import { Activity, Cpu, Bot, Printer, AudioWaveform, Binary, Box } from 'lucide-react';

/**
 * The visual identity of an asset: its uploaded photo, or a solid category tile with the category's icon.
 * Categories get fixed, solid brand-family colours so the grid can be scanned by type at a glance.
 */
export const CATEGORY_ART = {
  Oscilloscopes: { icon: Activity, tone: 'navy' },
  'FPGA Boards': { icon: Cpu, tone: 'teal' },
  'AI & Robotics': { icon: Bot, tone: 'violet' },
  '3D Printers': { icon: Printer, tone: 'amber' },
  'Signal Generators': { icon: AudioWaveform, tone: 'blue' },
  'Logic Analyzers': { icon: Binary, tone: 'slate' },
};

export function EquipmentMedia({ item, src, size = 'card', children }) {
  const art = CATEGORY_ART[item?.category] ?? { icon: Box, tone: 'slate' };
  const photo = src ?? item?.imageUrl;
  const Icon = art.icon;
  return (
    <div className={`media media--${size} ${photo ? 'media--photo' : `media--${art.tone}`}`}>
      {photo
        ? <img src={photo} alt={item?.name ? `Photo of ${item.name}` : 'Equipment photo'} loading="lazy" decoding="async" />
        : <Icon className="media__icon" strokeWidth={1.5} aria-hidden="true" />}
      {children}
    </div>
  );
}
