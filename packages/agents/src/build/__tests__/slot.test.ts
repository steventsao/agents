import { createElement as h, isValidElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { Slot, mergeProps } from "../slot";

// Pure prop-merge logic — testable without a DOM (no rendering).

describe("mergeProps (asChild merge rules)", () => {
  it("composes event handlers: child runs first, then slot", () => {
    const order: string[] = [];
    const child = () => order.push("child");
    const slot = () => order.push("slot");
    const merged = mergeProps({ onClick: slot }, { onClick: child });
    (merged.onClick as () => void)();
    expect(order).toEqual(["child", "slot"]);
  });

  it("keeps the lone handler when only one side has it", () => {
    const slot = vi.fn();
    expect(mergeProps({ onClick: slot }, {}).onClick).toBe(slot);
    const child = vi.fn();
    expect(mergeProps({}, { onClick: child }).onClick).toBe(child);
  });

  it("merges style (child wins) and concatenates className", () => {
    const merged = mergeProps(
      { style: { color: "red", margin: 0 }, className: "base" },
      { style: { color: "blue" }, className: "extra" }
    );
    expect(merged.style).toEqual({ color: "blue", margin: 0 });
    expect(merged.className).toBe("base extra");
  });

  it("lets the child override other props, falling back to the slot's", () => {
    const merged = mergeProps(
      { "data-agent": "Orchestrator", disabled: true, type: "button" },
      { disabled: false }
    );
    expect(merged.disabled).toBe(false); // child overrides
    expect(merged["data-agent"]).toBe("Orchestrator"); // slot-only survives
    expect(merged.type).toBe("button");
  });

  it("composes refs into one callback that writes both", () => {
    const slotRef = vi.fn();
    let childCurrent: unknown = null;
    const childRef = { current: childCurrent };
    const merged = mergeProps({ ref: slotRef }, { ref: childRef });
    (merged.ref as (n: unknown) => void)("NODE");
    expect(slotRef).toHaveBeenCalledWith("NODE");
    expect(childRef.current).toBe("NODE");
  });
});

describe("Slot", () => {
  it("clones the single child with merged props", () => {
    const childOnClick = vi.fn();
    const slotOnClick = vi.fn();
    const el = h(
      Slot,
      { onClick: slotOnClick, "data-ready": "" },
      h("button", { onClick: childOnClick, className: "fancy" }, "Go")
    );
    // Slot is a component; render it by calling its type with props.
    const out = (Slot as (p: Record<string, unknown>) => unknown)({
      onClick: slotOnClick,
      "data-ready": "",
      children: h("button", { onClick: childOnClick, className: "fancy" }, "Go")
    });
    expect(isValidElement(out)).toBe(true);
    const props = (out as { props: Record<string, unknown> }).props;
    expect(props.className).toBe("fancy");
    expect(props["data-ready"]).toBe("");
    (props.onClick as () => void)();
    expect(childOnClick).toHaveBeenCalledOnce();
    expect(slotOnClick).toHaveBeenCalledOnce();
    expect(el).toBeTruthy();
  });

  it("renders nothing when the child isn't a single element", () => {
    const out = (Slot as (p: Record<string, unknown>) => unknown)({
      children: "just text"
    });
    expect(out).toBeNull();
  });
});
