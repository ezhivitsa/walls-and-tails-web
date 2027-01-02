/**
 * Shared hand-drawn `SketchButton` React component with scoped CSS Module
 * styles (`src/ui/components/button/`).
 */
import type { ButtonHTMLAttributes, Ref } from 'react';

import styles from './sketchButton.module.css';

/** Visual variants matching BEM modifiers on `SketchButton`. */
export enum SketchButtonVariant {
  DEFAULT = 'default',
  PRIMARY = 'primary',
  DANGER = 'danger',
  ICON = 'icon',
  SUBTLE = 'subtle',
}

type NativeButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'type'>;

/** Props accepted by `SketchButton` (always rendered with `type="button"`). */
export interface SketchButtonProps extends NativeButtonProps {
  readonly variant?: SketchButtonVariant;
  readonly ref?: Ref<HTMLButtonElement>;
}

const BASE_CLASS = styles['sketch-button'];
const PRIMARY_CLASS = styles['sketch-button--primary'];
const DANGER_CLASS = styles['sketch-button--danger'];
const ICON_CLASS = styles['sketch-button--icon'];
const SUBTLE_CLASS = styles['sketch-button--subtle'];

const VARIANT_CLASSES: Readonly<Record<SketchButtonVariant, string>> = {
  [SketchButtonVariant.DEFAULT]: BASE_CLASS,
  [SketchButtonVariant.PRIMARY]: `${BASE_CLASS} ${PRIMARY_CLASS}`,
  [SketchButtonVariant.DANGER]: `${BASE_CLASS} ${DANGER_CLASS}`,
  [SketchButtonVariant.ICON]: `${BASE_CLASS} ${ICON_CLASS}`,
  [SketchButtonVariant.SUBTLE]: `${BASE_CLASS} ${SUBTLE_CLASS}`,
};

/** Combines the scoped button variant classes with caller BEM classes. */
function buildButtonClassName(
  variant: SketchButtonVariant,
  extraClass?: string,
): string {
  const base = VARIANT_CLASSES[variant];
  return extraClass ? `${base} ${extraClass}` : base;
}

/** Renders a hand-drawn notebook button with consistent scoped BEM styling. */
export function SketchButton({
  variant = SketchButtonVariant.DEFAULT,
  className,
  ref,
  ...rest
}: SketchButtonProps) {
  return (
    <button
      ref={ref}
      type="button"
      className={buildButtonClassName(variant, className)}
      {...rest}
    />
  );
}
