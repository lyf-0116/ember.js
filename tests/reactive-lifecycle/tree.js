import { TREE_SHAPE } from './metrics.js';

export function createTree(generation) {
  const sections = [];
  let cellIndex = 0;

  for (let sectionIndex = 0; sectionIndex < TREE_SHAPE.sections; sectionIndex += 1) {
    const sectionId = `g${generation}-section-${sectionIndex}`;
    const panels = [];

    for (let panelIndex = 0; panelIndex < TREE_SHAPE.panelsPerSection; panelIndex += 1) {
      const panelId = `${sectionId}-panel-${panelIndex}`;
      const rows = [];

      for (let rowIndex = 0; rowIndex < TREE_SHAPE.rowsPerPanel; rowIndex += 1) {
        const rowId = `${panelId}-row-${rowIndex}`;
        const cells = [];

        for (let cellIndexInRow = 0; cellIndexInRow < TREE_SHAPE.cellsPerRow; cellIndexInRow += 1) {
          const cellId = `${rowId}-cell-${cellIndexInRow}`;
          const cohort = cellIndex % 5 === 0 ? 'alpha' : 'beta';
          cells.push({
            id: cellId,
            metricKey: `cell:${cellId}`,
            label: `Cell ${cellIndex + 1}`,
            base: cellIndex + 1,
            cohort,
          });
          cellIndex += 1;
        }

        rows.push({
          id: rowId,
          metricKey: `row:${rowId}`,
          cells,
        });
      }

      panels.push({
        id: panelId,
        metricKey: `panel:${panelId}`,
        rows,
      });
    }

    sections.push({
      id: sectionId,
      metricKey: `section:${sectionId}`,
      panels,
    });
  }

  return { generation, sections };
}
