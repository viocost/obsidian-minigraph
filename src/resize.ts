/** Smallest list, and the least graph height a resize leaves, in pixels. */
const MIN_LIST = 48;
const MIN_GRAPH = 120;

export interface ListResizer {
	/** Share of the pane height (0–1), or null for the default: as tall as its content, at most a fifth. */
	set: (share: number | null) => void;
}

/** Makes `handle`, sitting between `graph` and `list` in the column `pane`, resize the list. */
export function listResizer(pane: HTMLElement, graph: HTMLElement, handle: HTMLElement, list: HTMLElement, onChange: (share: number | null) => void): ListResizer {
	let share: number | null = null;
	let drag: { id: number; y: number; height: number } | null = null;

	const set = (v: number | null) => {
		share = v;
		list.style.height = v === null ? "" : `${(v * 100).toFixed(2)}%`;
		list.classList.toggle("is-resized", v !== null);
	};
	const resizeTo = (px: number) => {
		const cs = getComputedStyle(pane);
		const total = pane.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
		if (total <= 0) return;
		const max = Math.max(MIN_LIST, list.offsetHeight + graph.offsetHeight - MIN_GRAPH);
		set(Math.min(1, Math.max(MIN_LIST, Math.min(max, px)) / total));
	};

	handle.addEventListener("pointerdown", (ev) => {
		if (ev.button !== 0) return;
		ev.preventDefault();
		handle.setPointerCapture(ev.pointerId);
		handle.classList.add("is-dragging");
		drag = { id: ev.pointerId, y: ev.clientY, height: list.offsetHeight };
	});
	handle.addEventListener("pointermove", (ev) => {
		if (drag?.id === ev.pointerId && ev.clientY !== drag.y) resizeTo(drag.height + drag.y - ev.clientY);
	});
	const end = (ev: PointerEvent) => {
		if (drag?.id !== ev.pointerId) return;
		drag = null;
		handle.classList.remove("is-dragging");
		onChange(share);
	};
	handle.addEventListener("pointerup", end);
	handle.addEventListener("pointercancel", end);
	handle.addEventListener("dblclick", () => {
		set(null);
		onChange(null);
	});
	handle.addEventListener("keydown", (ev) => {
		if (ev.key !== "ArrowUp" && ev.key !== "ArrowDown") return;
		ev.preventDefault();
		resizeTo(list.offsetHeight + (ev.key === "ArrowUp" ? 24 : -24));
		onChange(share);
	});
	return { set };
}
