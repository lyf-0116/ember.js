import Component from '@glimmer/component';
import { registerDestructor } from '@ember/destroyable';
import Cell from './cell.gjs';
import { markRender, registerComponent, unregisterComponent } from './metrics.js';

export default class Row extends Component {
  constructor(owner, args) {
    super(owner, args);
    registerComponent(args.metricKey, this, 'row');
    registerDestructor(this, () => unregisterComponent(args.metricKey));
  }

  <template>
    <div class='row level-three' data-row-id={{@row.id}}>
      {{#each @row.cells key='id' as |cell|}}
        <Cell @cell={{cell}} @metricKey={{cell.metricKey}} />
      {{/each}}
      {{markRender @metricKey}}
    </div>
  </template>
}
