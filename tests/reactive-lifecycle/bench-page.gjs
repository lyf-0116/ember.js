import Component from '@glimmer/component';
import { registerDestructor } from '@ember/destroyable';
import { service } from '@ember/service';
import Section from './section.gjs';
import ServicePair from './service-probe.gjs';
import { createTree } from './tree.js';
import { markRender, metrics, registerComponent, unregisterComponent } from './metrics.js';

export default class BenchPage extends Component {
  @service harness;
  generation;
  tree;

  constructor(owner, args) {
    super(owner, args);
    this.generation = metrics.generation += 1;
    this.tree = createTree(this.generation);
    const metricKey = `bench-root:generation-${this.generation}`;
    registerComponent(metricKey, this, 'bench-root');
    registerDestructor(this, () => unregisterComponent(metricKey));
  }

  get renderKey() {
    return `bench-page:generation-${this.generation}`;
  }

  <template>
    <main class='bench-route' data-route='bench' data-generation={{this.generation}}>
      <header class='bench-header'>
        <h1>Reactive lifecycle workload</h1>
        <ServicePair />
      </header>
      <div class='tree-root' data-tree-root='true'>
        {{#each this.tree.sections key='id' as |section|}}
          <Section @section={{section}} @metricKey={{section.metricKey}} />
        {{/each}}
      </div>
      {{markRender this.renderKey}}
    </main>
  </template>
}
