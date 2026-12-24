/**
 * Shared DOM query helpers for React UI component tests (`src/ui/testing/`).
 */

/** Looks up an element by ID inside `root` or fails the test loudly. */
export function getRequiredElement<T extends Element = HTMLElement>(
  root: ParentNode,
  id: string,
): T {
  const element = root.querySelector(`#${id}`);
  if (!element) {
    throw new Error(`Expected element #${id} to be rendered.`);
  }
  return element as T;
}
