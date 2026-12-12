import Component from '@glimmer/component';
import { service } from '@ember/service';
import { markRender, metrics } from './metrics.js';

export class ServiceConsumer extends Component {
  @service harness;

  constructor(owner, args) {
    super(owner, args);
    metrics.serviceConsumers.set(args.label, new WeakRef(this));
  }

  <template>
    <span
      class='service-consumer'
      data-service-consumer={{@label}}
      data-shared={{this.harness.sharedState}}
    >{{this.harness.sharedState}}</span>
    {{markRender @metricKey}}
  </template>
}

export default class ServicePair extends Component {
  <template>
    <div class='service-pair' data-service-pair='true'>
      <ServiceConsumer @label='a' @metricKey='service-consumer-a' />
      <ServiceConsumer @label='b' @metricKey='service-consumer-b' />
    </div>
  </template>
}
