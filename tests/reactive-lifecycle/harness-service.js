import Service from '@ember/service';
import { tracked } from '@glimmer/tracking';

export default class HarnessService extends Service {
  @tracked pulse = 0;
  @tracked calcA = 10;
  @tracked calcB = 20;
  @tracked sharedState = 'initial';
}
