(function attachKivoGraphLayout(scope) {
  const GRAPH_MIN_WIDTH = 64;
  const GRAPH_DEFAULT_LANE_WIDTH = 18;
  const GRAPH_PADDING = 28;

  const clamp = (value, minimum, maximum) => Math.max(minimum, Math.min(maximum, value));

  // Only compress the part of history that needs it. A row entered by
  // lane 0 alone is a safe boundary: its x coordinate never changes.
  function layout(commits = [], options = {}) {
    const maximumWidth = Math.max(GRAPH_MIN_WIDTH, Math.floor(options.maximumWidth ?? 176));
    const preferred = options.laneWidth ?? GRAPH_DEFAULT_LANE_WIDTH;
    const sections = [];
    let laneCount = 1;
    let count = 1;
    for (const [index, commit] of commits.entries()) {
      const incoming = commit.incomingLanes || [];
      const outgoing = commit.parentLanes || [];
      const fork = commit.lane > 0 || outgoing.some(lane => lane > 0);
      if (index && (count > 1 || fork) && !incoming.some(lane => lane > 0)) {
        sections.push({ end: index, count });
        count = 1;
      }
      for (const lane of [commit.lane, ...incoming, ...outgoing]) {
        if (Number.isFinite(lane)) count = Math.max(count, lane + 1);
      }
      laneCount = Math.max(laneCount, count);
    }
    sections.push({ end: commits.length, count });

    const graphWidth = clamp(Math.ceil((laneCount - 1) * preferred + GRAPH_PADDING), GRAPH_MIN_WIDTH, maximumWidth);
    const origin = Math.min(32, Math.round((graphWidth - Math.min(2, laneCount - 1) * preferred) / 2));
    const available = graphWidth - origin - GRAPH_PADDING / 2;
    const metrics = lanes => {
      const laneWidth = Math.min(preferred, available / Math.max(1, lanes - 1));
      return {
        laneWidth,
        nodeRadius: clamp(laneWidth * .38, 1.2, 4.25),
        mergeNodeRadius: clamp(laneWidth * .39, 1.4, 4.25)
      };
    };
    const densest = metrics(laneCount);
    const compressed = densest.laneWidth < preferred;
    const rows = [];
    if (compressed) {
      for (const section of sections) {
        const size = metrics(section.count);
        while (rows.length < section.end) rows.push(size);
      }
    }
    return { laneCount, graphWidth, origin, compressed, rows, ...densest };
  }

  /**
   * Return the small, overscanned portion of a long history that should exist
   * in the DOM. The complete commit sequence stays in memory so its graph
   * topology is untouched; this only avoids rendering thousands of rows.
   */
  function visibleRange(length, options = {}) {
    const total = Math.max(0, Math.floor(Number(length) || 0));
    const rowHeight = Math.max(1, Math.floor(Number(options.rowHeight) || 26));
    const viewportHeight = Math.max(rowHeight, Math.floor(Number(options.viewportHeight) || rowHeight * 18));
    const overscan = Math.max(0, Math.floor(Number(options.overscan) || 0));
    const totalHeight = total * rowHeight;
    const maximumScrollTop = Math.max(0, totalHeight - viewportHeight);
    const scrollTop = Math.max(0, Math.min(Number(options.scrollTop) || 0, maximumScrollTop));
    const firstVisible = Math.floor(scrollTop / rowHeight);
    const visibleRows = Math.max(1, Math.ceil(viewportHeight / rowHeight));
    const start = Math.max(0, firstVisible - overscan);
    const end = Math.min(total, firstVisible + visibleRows + overscan);
    return {
      start,
      end,
      scrollTop,
      topSpacer: start * rowHeight,
      bottomSpacer: Math.max(0, total - end) * rowHeight,
      totalHeight
    };
  }

  scope.KivoGraphLayout = { layout, visibleRange };
})(globalThis);
