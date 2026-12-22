// The file contents for the current environment will overwrite these during build.
// The build system defaults to the dev environment which uses `environment.ts`, but if you do
// `ng build --env=prod` then `environment.prod.ts` will be used instead.
// The list of which env maps to which file can be found in `.angular-cli.json`.
import { APP_VERSION } from './version';

import { ConfigParams } from '@app/state/config-params';

export const environment: ConfigParams = {
  production: false,
  environment: 'uat',
  // Same origin: workers/uat-graphql-proxy forwards it to api-testing.
  graphql_endpoint: '/graphql',
  version: APP_VERSION,
  auth_endpoint: 'https://api-testing.communitytechaid.org.uk/auth/user',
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
