import Component from '@glimmer/component';
import { registerDestructor } from '@ember/destroyable';
import Panel from './panel.gjs';
import { markRender, registerComponent, unregisterComponent } from './metrics.js';

export default class Section extends Component {
  constructor(owner, args) {
    super(owner, args);
    registerComponent(args.metricKey, this, 'section');
    registerDestructor(this, () => unregisterComponent(args.metricKey));
  }

  <template>
    <section class='section level-one' data-section-id={{@section.id}}>
      {{#each @section.panels key='id' as |panel|}}
        <Panel @panel={{panel}} @metricKey={{panel.metricKey}} />
      {{/each}}
      {{markRender @metricKey}}
    </section>
  </template>
}
