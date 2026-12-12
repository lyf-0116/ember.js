import Component from '@glimmer/component';
import { registerDestructor } from '@ember/destroyable';
import { cached } from '@glimmer/tracking';
import { service } from '@ember/service';
import {
  markRender,
  noteEvaluation,
  notePulseRender,
  registerComponent,
  startCellTimer,
  stopCellTimer,
  subscribeCell,
  unregisterComponent,
} from './metrics.js';

export default class Cell extends Component {
  @service harness;
  timerHandle;
  unsubscribe;

  constructor(owner, args) {
    super(owner, args);
    const metricKey = this.args.metricKey;
    registerComponent(metricKey, this, 'cell');
    this.timerHandle = startCellTimer(metricKey);
    this.unsubscribe = subscribeCell(metricKey);

    registerDestructor(this, () => {
      stopCellTimer(metricKey, this.timerHandle);
      this.unsubscribe();
      unregisterComponent(metricKey);
    });
  }

  get isAlphaCohort() {
    return this.args.cell.cohort === 'alpha';
  }

  @cached
  get pulseProbe() {
    notePulseRender(this.args.metricKey);
    return this.harness.pulse;
  }

  get computedValue() {
    noteEvaluation(`${this.args.metricKey}:plain`);
    return `${this.args.cell.base}:${this.harness.calcA}:${this.harness.calcB}`;
  }

  @cached
  get cachedComputedValue() {
    noteEvaluation(`${this.args.metricKey}:cached`);
    return `${this.args.cell.base}@${this.harness.calcA}+${this.harness.calcB}`;
  }

  <template>
    <div
      class='cell level-four'
      data-cell-id={{@cell.id}}
      data-cohort={{@cell.cohort}}
      data-base={{@cell.base}}
      data-derived={{this.computedValue}}
      data-cached-derived={{this.cachedComputedValue}}
    >
      <span class='cell-label'>{{@cell.label}}</span>
      {{#if this.isAlphaCohort}}
        <span class='cell-pulse' data-pulse={{this.pulseProbe}}>{{this.pulseProbe}}</span>
      {{/if}}
      <span class='cell-computed'>{{this.cachedComputedValue}}</span>
      {{markRender @metricKey}}
    </div>
  </template>
}
