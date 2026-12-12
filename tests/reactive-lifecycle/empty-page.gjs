import Component from '@glimmer/component';
import { registerDestructor } from '@ember/destroyable';
import { markRender, registerComponent, unregisterComponent } from './metrics.js';

export default class EmptyPage extends Component {
  constructor(owner, args) {
    super(owner, args);
    registerComponent('empty-page', this, 'empty-root');
    registerDestructor(this, () => unregisterComponent('empty-page'));
  }

  <template>
    <section class='empty-route' data-route='empty'>
      <h1>Empty route</h1>
      <p>The 200-component tree has been torn down.</p>
      {{markRender 'empty-page'}}
    </section>
  </template>
}
