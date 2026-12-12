import Component from '@glimmer/component';
import { registerDestructor } from '@ember/destroyable';
import Row from './row.gjs';
import { markRender, registerComponent, unregisterComponent } from './metrics.js';

export default class Panel extends Component {
  constructor(owner, args) {
    super(owner, args);
    registerComponent(args.metricKey, this, 'panel');
    registerDestructor(this, () => unregisterComponent(args.metricKey));
  }

  <template>
    <div class='panel level-two' data-panel-id={{@panel.id}}>
      {{#each @panel.rows key='id' as |row|}}
        <Row @row={{row}} @metricKey={{row.metricKey}} />
      {{/each}}
      {{markRender @metricKey}}
    </div>
  </template>
}
