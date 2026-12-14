import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

afterEach(() => {
  cleanup();
});

// jsdom no calcula layout; ProseMirror pide rectángulos al enfocar y al hacer
// scroll hasta el cursor. Rectángulos vacíos bastan para los tests.
function emptyRects(): DOMRectList {
  const list = [] as unknown as DOMRectList & DOMRect[];
  return Object.assign(list, { item: () => null });
}
if (typeof Range !== "undefined" && !Range.prototype.getClientRects) {
  Range.prototype.getClientRects = emptyRects;
  Range.prototype.getBoundingClientRect = () => new DOMRect();
}
if (typeof document !== "undefined" && !document.elementFromPoint) {
  document.elementFromPoint = () => null;
}
