/**
 * Shared hand-drawn `.sketch-button` React component backed by
 * `src/styles/button.css` (`src/ui/button/`).
 */
import type { ButtonHTMLAttributes, Ref } from 'react';

/** Visual variants matching BEM modifiers on `.sketch-button`. */
export enum SketchButtonVariant {
  DEFAULT = 'default',
  PRIMARY = 'primary',
  ICON = 'icon',
}

type NativeButtonProps = Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  'type'
>;

/** Props accepted by `SketchButton` (always rendered with `type="button"`). */
export interface SketchButtonProps extends NativeButtonProps {
  readonly variant?: SketchButtonVariant;
  readonly ref?: Ref<HTMLButtonElement>;
}

const VARIANT_CLASSES: Readonly<Record<SketchButtonVariant, string>> = {
  [SketchButtonVariant.DEFAULT]: 'sketch-button',
  [SketchButtonVariant.PRIMARY]: 'sketch-button sketch-button--primary',
  [SketchButtonVariant.ICON]: 'sketch-button sketch-button--icon',
};

/** Combines the `.sketch-button` variant classes with caller BEM classes. */
function buildButtonClassName(
  variant: SketchButtonVariant,
  extraClass?: string,
): string {
  const base = VARIANT_CLASSES[variant];
  return extraClass ? `${base} ${extraClass}` : base;
}

/** Renders a hand-drawn notebook button with consistent BEM styling. */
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
