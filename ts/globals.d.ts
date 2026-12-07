// SortableJS and Bootstrap are loaded with <script> tags from a CDN (see the templates),
// so they're globals at runtime. These declarations tell TypeScript about them.

declare const Sortable: typeof import("sortablejs");

// Only the parts of Bootstrap's modal we use.
declare namespace bootstrap {
  class Modal {
    constructor(element: Element);
    static getInstance(element: Element): Modal | null;
    show(): void;
    hide(): void;
  }
}
