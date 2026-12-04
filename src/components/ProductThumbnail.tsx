import React from 'react';
import { Flame, Package, PlugZap, Sparkles, Trash2, Utensils } from 'lucide-react';

interface ProductThumbnailProps {
  categoryName: string;
  stdCode: string;
  size?: 'sm' | 'md';
}

export const ProductThumbnail: React.FC<ProductThumbnailProps> = ({
  categoryName,
  stdCode,
  size = 'sm',
}) => {
  const lower = categoryName.toLowerCase();
  let Icon = Package;
  let tintClass =
    'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300';

  if (lower.includes('kettle') || lower.includes('appliance')) {
    Icon = Utensils;
    tintClass =
      'bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-300';
  } else if (lower.includes('heat') || lower.includes('cool')) {
    Icon = Flame;
    tintClass =
      'bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-300';
  } else if (lower.includes('cable') || lower.includes('power')) {
    Icon = PlugZap;
    tintClass =
      'bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-300';
  } else if (lower.includes('bin') || lower.includes('storage') || lower.includes('homeware')) {
    Icon = Trash2;
    tintClass =
      'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-300';
  } else if (lower.includes('clean') || lower.includes('laundry')) {
    Icon = Sparkles;
    tintClass =
      'bg-cyan-50 text-cyan-600 dark:bg-cyan-950/60 dark:text-cyan-300';
  }

  const dim = size === 'md' ? 'w-11 h-11 rounded-lg' : 'w-8 h-8 rounded-md';
  const iconDim = size === 'md' ? 'w-5 h-5' : 'w-4 h-4';

  return (
    <div
      className={`${dim} ${tintClass} border border-slate-200/70 dark:border-slate-700/70 flex items-center justify-center shrink-0`}
      title={stdCode}
      aria-hidden="true"
    >
      <Icon className={iconDim} />
    </div>
  );
};
