// A minimal Radix-style `Slot` — the mechanism behind `asChild`.
//
// Instead of rendering its own element, a component renders `<Slot {...props}>`
// around the single child the user passed, and `Slot` merges those props onto
// that child via `cloneElement`. This is how a primitive lends its behavior to
// *your* markup: event handlers are composed (yours runs, then ours), `style` and
// `className` are combined, and refs are composed so both sides get the node.
//
// Only behavior/props flow through here — state is exposed separately (context +
// the `useMeshAgent` hook in ./mesh), exactly as Radix splits the two concerns.

import {
  cloneElement,
  isValidElement,
  type ReactElement,
  type ReactNode
} from "react";

type Props = Record<string, unknown>;
type RefLike =
  | ((node: unknown) => void)
  | { current: unknown }
  | null
  | undefined;

/** Compose refs into one callback ref that writes to all of them. */
function composeRefs(...refs: RefLike[]): (node: unknown) => void {
  return (node) => {
    for (const ref of refs) {
      if (typeof ref === "function") ref(node);
      else if (ref && typeof ref === "object") ref.current = node;
    }
  };
}

/**
 * Merge `slotProps` (what the primitive injects) onto `childProps` (the user's
 * element), Radix-style:
 * - `on*` handlers present on both are composed — the child's runs first, then
 *   the slot's;
 * - `style` is shallow-merged with the child winning, `className` concatenated;
 * - `ref` is composed; any other prop the child sets overrides the slot's.
 */
export function mergeProps(slotProps: Props, childProps: Props): Props {
  const merged: Props = { ...slotProps };
  for (const key in childProps) {
    const slotValue = slotProps[key];
    const childValue = childProps[key];
    if (key === "ref") continue; // composed below
    if (/^on[A-Z]/.test(key)) {
      if (typeof slotValue === "function" && typeof childValue === "function") {
        merged[key] = (...args: unknown[]) => {
          (childValue as (...a: unknown[]) => void)(...args);
          (slotValue as (...a: unknown[]) => void)(...args);
        };
      } else {
        merged[key] = childValue ?? slotValue;
      }
    } else if (key === "style") {
      merged.style = { ...(slotValue as object), ...(childValue as object) };
    } else if (key === "className") {
      merged.className = [slotValue, childValue].filter(Boolean).join(" ");
    } else {
      merged[key] = childValue !== undefined ? childValue : slotValue;
    }
  }
  if (slotProps.ref !== undefined || childProps.ref !== undefined) {
    merged.ref = composeRefs(
      slotProps.ref as RefLike,
      childProps.ref as RefLike
    );
  }
  return merged;
}

export interface SlotProps {
  children?: ReactNode;
  [prop: string]: unknown;
}

/**
 * Render the single child with the slot's props merged in (see {@link mergeProps}).
 * Backs `asChild`: the user brings their own element, the primitive lends it
 * behavior. Renders nothing if `children` isn't a single element.
 */
export function Slot({ children, ...slotProps }: SlotProps): ReactNode {
  if (!isValidElement(children)) return null;
  const child = children as ReactElement;
  return cloneElement(
    child,
    mergeProps(slotProps, (child.props ?? {}) as Props)
  );
}
