// UAT environment for local e2e testing.
// Uses relative URLs so the Angular dev server proxy can forward requests to the UAT backend,
// avoiding CORS errors when running Playwright tests from localhost.
// See src/proxy.conf.uat.json and the 'uat-local' serve configuration in angular.json.
import { APP_VERSION } from './version';

import { ConfigParams } from '@app/state/config-params';

export const environment: ConfigParams = {
  production: false,
  environment: 'uat',
  graphql_endpoint: '/graphql',
  version: APP_VERSION,
  auth_endpoint: '/auth/user',
  auth_audience: 'https://api.communitytechaid.org.uk',
  auth_client_id: 'ANqygfpxC0j2pEmErFb5rWOIUnfnkk5O', // TechAid Dashboard - Dev & UAT
  auth_enabled: true,
  remote_config: false,
  pdf_generator_url: 'https://script.google.com/macros/s/AKfycbwvsi92ddWWf_LDn6rJdY3b9eTU0UfqIWwZsSpUCy8xrtdW1R6HsKwFECqbMMZRH-J1/exec',
  turnstile_site_key: '1x00000000000000000000AA',
  public_app_url: 'https://request-testing.communitytechaid.org.uk',
  feature_prep_mode: true,
  dev_tech_wildcard: true,
};
