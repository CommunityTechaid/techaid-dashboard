# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

`master` tracks the latest state deployed to production. A new versioned
section is cut from `[Unreleased]` each time `master` advances after a
successful production deploy (see "Release Workflow" in `CLAUDE.md`).

## [2.8.0](https://github.com/CommunityTechaid/techaid-dashboard/compare/v2.7.0...v2.8.0) (2026-12-22)


### Features

* fetch the API version for the footer only after login ([#486](https://github.com/CommunityTechaid/techaid-dashboard/issues/486)) ([c7a4155](https://github.com/CommunityTechaid/techaid-dashboard/commit/c7a41554b2e52806525843b323f1e42fb2bcfd98))
* send the public pages to the standalone public app when public-pages-moved is on ([#488](https://github.com/CommunityTechaid/techaid-dashboard/issues/488)) ([d2b78ba](https://github.com/CommunityTechaid/techaid-dashboard/commit/d2b78bad9c69ca8155a5f35cd4f997f806706d44))
* serve UAT GraphQL from the dashboard's own origin; handle an expired Access session ([#498](https://github.com/CommunityTechaid/techaid-dashboard/issues/498)) ([dd42eaa](https://github.com/CommunityTechaid/techaid-dashboard/commit/dd42eaa3fe55264f430425a4ca10ef92f209da5e))
* **uat-graphql-proxy:** send an Access service token to api-testing ([#499](https://github.com/CommunityTechaid/techaid-dashboard/issues/499)) ([15d0911](https://github.com/CommunityTechaid/techaid-dashboard/commit/15d0911f20947d0fe8437bef92b3fc32cb1af3a9))


### Bug Fixes

* **delivery-booking:** make the day and time choices real buttons ([#501](https://github.com/CommunityTechaid/techaid-dashboard/issues/501)) ([43ab080](https://github.com/CommunityTechaid/techaid-dashboard/commit/43ab08042b64cd19b5267abe7a03d50761191aa8))
* **places-proxy:** allow the standalone public request app's origins ([#487](https://github.com/CommunityTechaid/techaid-dashboard/issues/487)) ([212331e](https://github.com/CommunityTechaid/techaid-dashboard/commit/212331e5f3f0c8421a7f92d35238ac9b217e6009))


### Reverts

* send the UAT edge credentials to the UAT hosts only ([#480](https://github.com/CommunityTechaid/techaid-dashboard/issues/480)) ([#483](https://github.com/CommunityTechaid/techaid-dashboard/issues/483)) ([c5a5bcb](https://github.com/CommunityTechaid/techaid-dashboard/commit/c5a5bcb625fef56e402277e5d9449141e434e7b9))

## [2.7.0](https://github.com/CommunityTechaid/techaid-dashboard/compare/v2.6.0...v2.7.0) (2026-12-16)


### Features

* History tab on the referee and donor pages ([#234](https://github.com/CommunityTechaid/techaid-dashboard/issues/234)) ([#473](https://github.com/CommunityTechaid/techaid-dashboard/issues/473)) ([3512dff](https://github.com/CommunityTechaid/techaid-dashboard/commit/3512dff04078a9073a61ee59f13cb240dc05fda4))
* **hosting:** serve the dashboard only through Cloudflare ([#460](https://github.com/CommunityTechaid/techaid-dashboard/issues/460)) ([1ee0801](https://github.com/CommunityTechaid/techaid-dashboard/commit/1ee0801b868cf1062647c4b51e8395df4ab22ed4))
* lock allocation statuses on low battery health ([#232](https://github.com/CommunityTechaid/techaid-dashboard/issues/232)) ([#418](https://github.com/CommunityTechaid/techaid-dashboard/issues/418)) ([a803f7d](https://github.com/CommunityTechaid/techaid-dashboard/commit/a803f7dbbb2c36942796945ef813046e39df149d))
* the "Status locked" banner names the flags that are ticked ([#448](https://github.com/CommunityTechaid/techaid-dashboard/issues/448)) ([96f6086](https://github.com/CommunityTechaid/techaid-dashboard/commit/96f6086d88e42cd75a46f1d0be4766b8180505fe))


### Bug Fixes

* **csp:** drop js.monitor.azure.com from connect-src ([#474](https://github.com/CommunityTechaid/techaid-dashboard/issues/474)) ([48f274c](https://github.com/CommunityTechaid/techaid-dashboard/commit/48f274c0368159eab90173a4f2b2d239fa9ad785))
* **e2e:** keep CORS preflights off the wire in [@uat-m2m](https://github.com/uat-m2m) browser specs ([#477](https://github.com/CommunityTechaid/techaid-dashboard/issues/477)) ([b96dc2e](https://github.com/CommunityTechaid/techaid-dashboard/commit/b96dc2ec3a853536ff32edf8dd6c097f9af8a2fc)), closes [#475](https://github.com/CommunityTechaid/techaid-dashboard/issues/475)
* flagged devices can't be moved by scanner/bulk update; ticked flags can always be released ([#449](https://github.com/CommunityTechaid/techaid-dashboard/issues/449)) ([#458](https://github.com/CommunityTechaid/techaid-dashboard/issues/458)) ([5720aa6](https://github.com/CommunityTechaid/techaid-dashboard/commit/5720aa6df3214f8b9f858a4e5657d5c1637c4169))
* **hooks:** package-age-guard ignores heredocs, quoted text and prose ([#467](https://github.com/CommunityTechaid/techaid-dashboard/issues/467)) ([778b31a](https://github.com/CommunityTechaid/techaid-dashboard/commit/778b31a7a962659079fb82730202fc001e7e17c6))
* stop the App Insights SDK fetching Microsoft's remote config ([#471](https://github.com/CommunityTechaid/techaid-dashboard/issues/471)) ([#472](https://github.com/CommunityTechaid/techaid-dashboard/issues/472)) ([9153b32](https://github.com/CommunityTechaid/techaid-dashboard/commit/9153b328b0f49ca5b2ad57ea583d064172aa41df))

## [2.6.0](https://github.com/CommunityTechaid/techaid-dashboard/compare/v2.5.0...v2.6.0) (2026-12-04)


### Features

* dev:tech opens the admin screens in non-production builds ([#424](https://github.com/CommunityTechaid/techaid-dashboard/issues/424)) ([c908e37](https://github.com/CommunityTechaid/techaid-dashboard/commit/c908e377aa776d3b834e116a7337016f9edffc55))
* fewer-devices task alert card ([#427](https://github.com/CommunityTechaid/techaid-dashboard/issues/427)) ([194a77d](https://github.com/CommunityTechaid/techaid-dashboard/commit/194a77d36410194e7effa24b031c91ea1689a436))
* Status since column and back/forward filter support on the Device Requests list ([#426](https://github.com/CommunityTechaid/techaid-dashboard/issues/426)) ([96a4f53](https://github.com/CommunityTechaid/techaid-dashboard/commit/96a4f53d8459a11078f407aed079259b6cad25eb))
* stock-based availability (Auto from stock) behind a feature flag ([#429](https://github.com/CommunityTechaid/techaid-dashboard/issues/429)) ([82dfc30](https://github.com/CommunityTechaid/techaid-dashboard/commit/82dfc300b786a4663afb5d0b19e36254b9267390))
* task-alert cards always show, without icons ([#428](https://github.com/CommunityTechaid/techaid-dashboard/issues/428)) ([d44fd87](https://github.com/CommunityTechaid/techaid-dashboard/commit/d44fd8732a420b3d0656c45ffd0198a092621ced))
* task-alert cards on the landing page, D&D prep banner and weekly-email settings ([#425](https://github.com/CommunityTechaid/techaid-dashboard/issues/425)) ([911db15](https://github.com/CommunityTechaid/techaid-dashboard/commit/911db15939f3c4ab1d66f6cd0f702764253e07d8))


### Bug Fixes

* **csp:** allow Cloudflare Web Analytics ([#445](https://github.com/CommunityTechaid/techaid-dashboard/issues/445)) ([380b680](https://github.com/CommunityTechaid/techaid-dashboard/commit/380b680b34f805f44260006c5b2f2351b944488a)), closes [#439](https://github.com/CommunityTechaid/techaid-dashboard/issues/439)
* D&D banners say "collection or delivery" instead of "collect or deliver" ([#444](https://github.com/CommunityTechaid/techaid-dashboard/issues/444)) ([88efbbd](https://github.com/CommunityTechaid/techaid-dashboard/commit/88efbbd244de724a95385a31a50d987ad0473c0b))
* D&D task-alert banners count what the dashboard cards count ([#441](https://github.com/CommunityTechaid/techaid-dashboard/issues/441)) ([168d7e5](https://github.com/CommunityTechaid/techaid-dashboard/commit/168d7e5c848d1cdef0f8d84ac0e75f6bcc159b72))
* **flags:** describe battery-health-enforcement on the Feature Flags tab ([#433](https://github.com/CommunityTechaid/techaid-dashboard/issues/433)) ([4dc5fc1](https://github.com/CommunityTechaid/techaid-dashboard/commit/4dc5fc1c155c49269f86a14b5804e5f0b24b8512))
* request and referee pages no longer accept *:organisations (server [#348](https://github.com/CommunityTechaid/techaid-dashboard/issues/348)) ([#415](https://github.com/CommunityTechaid/techaid-dashboard/issues/415)) ([51ff2e5](https://github.com/CommunityTechaid/techaid-dashboard/commit/51ff2e5fe3a070e8125e0f4ce6d97804bbead45c))
* the old-server referee lookup no longer declares an unused $borough ([#447](https://github.com/CommunityTechaid/techaid-dashboard/issues/447)) ([c8f7be6](https://github.com/CommunityTechaid/techaid-dashboard/commit/c8f7be6fff09de4b660ac766a668ce98aae95845))

## [2.5.0](https://github.com/CommunityTechaid/techaid-dashboard/compare/v2.4.0...v2.5.0) (2026-11-16)


### Features

* native equalities form on the public request form, behind a flag ([#410](https://github.com/CommunityTechaid/techaid-dashboard/issues/410)) ([749ed1c](https://github.com/CommunityTechaid/techaid-dashboard/commit/749ed1cc3eedc8432a35858a0ad224ce6f661fee))


### Bug Fixes

* label and describe the native-equalities-form flag on the Feature Flags tab ([#413](https://github.com/CommunityTechaid/techaid-dashboard/issues/413)) ([40b4939](https://github.com/CommunityTechaid/techaid-dashboard/commit/40b4939d8461dc4eb5d183afb22547b0fedc8746))

## [2.4.0](https://github.com/CommunityTechaid/techaid-dashboard/compare/v2.3.0...v2.4.0) (2026-11-16)


### Features

* friendly error toasts with an error ref ([#381](https://github.com/CommunityTechaid/techaid-dashboard/issues/381)) ([#400](https://github.com/CommunityTechaid/techaid-dashboard/issues/400)) ([3f77755](https://github.com/CommunityTechaid/techaid-dashboard/commit/3f77755f98de4f792cd56b475a524b97dbb558d1))
* friendly inline error messages with an error ref ([#381](https://github.com/CommunityTechaid/techaid-dashboard/issues/381)) ([#402](https://github.com/CommunityTechaid/techaid-dashboard/issues/402)) ([2ca2734](https://github.com/CommunityTechaid/techaid-dashboard/commit/2ca2734e373fb5983d22d1c465631df597c0bd0e))
* organisation allowance filter and membership history tab ([#331](https://github.com/CommunityTechaid/techaid-dashboard/issues/331)) ([ef3d1a5](https://github.com/CommunityTechaid/techaid-dashboard/commit/ef3d1a5429d2b0622d2370988b4cacff5fde089f)), closes [#234](https://github.com/CommunityTechaid/techaid-dashboard/issues/234)
* send an error ref with every GraphQL request and report GraphQL errors to App Insights ([#381](https://github.com/CommunityTechaid/techaid-dashboard/issues/381)) ([#397](https://github.com/CommunityTechaid/techaid-dashboard/issues/397)) ([9e402a3](https://github.com/CommunityTechaid/techaid-dashboard/commit/9e402a385302592f7797dfc6622a1703fdd15bad))
* simplify battery health colour coding to green/red at 50% ([#231](https://github.com/CommunityTechaid/techaid-dashboard/issues/231)) ([#313](https://github.com/CommunityTechaid/techaid-dashboard/issues/313)) ([f4adc37](https://github.com/CommunityTechaid/techaid-dashboard/commit/f4adc374deb7405bc58eaa3d784e98e6a340037e))


### Bug Fixes

* a failed feature-flags request is no longer cached for the page load ([#326](https://github.com/CommunityTechaid/techaid-dashboard/issues/326)) ([#333](https://github.com/CommunityTechaid/techaid-dashboard/issues/333)) ([d336f9b](https://github.com/CommunityTechaid/techaid-dashboard/commit/d336f9bc929f3a4ef13b51f7fdb4699c1c220446))
* a header click on any table reverses the sort instead of clearing it ([#336](https://github.com/CommunityTechaid/techaid-dashboard/issues/336)) ([270b324](https://github.com/CommunityTechaid/techaid-dashboard/commit/270b3248d834ed880eb4484628bdee731d19f4cb))
* a stale staff session never sends a public-page visitor to login ([#390](https://github.com/CommunityTechaid/techaid-dashboard/issues/390)) ([86d3e3f](https://github.com/CommunityTechaid/techaid-dashboard/commit/86d3e3f5453e3ecd86b29d70dc9cd68eef86eb74))
* address suggestions render as soon as they arrive on OnPush forms ([#327](https://github.com/CommunityTechaid/techaid-dashboard/issues/327)) ([#328](https://github.com/CommunityTechaid/techaid-dashboard/issues/328)) ([29b33fb](https://github.com/CommunityTechaid/techaid-dashboard/commit/29b33fbbb550071aea03d40e2051cd5a825cdd40))
* creating a parent donor works after clearing the address ([#385](https://github.com/CommunityTechaid/techaid-dashboard/issues/385)) ([97a48df](https://github.com/CommunityTechaid/techaid-dashboard/commit/97a48df472b3c873060c755a4f78cba27386afa9))
* D&D explains hidden rows, counts the commercial filter once and labels badges ([#340](https://github.com/CommunityTechaid/techaid-dashboard/issues/340)) ([cf35c0e](https://github.com/CommunityTechaid/techaid-dashboard/commit/cf35c0e93163fa49cb50941d7ca715accc1dc0f2))
* D&D table loads once, keeps its pager after an error and gains a filter RESET ([#291](https://github.com/CommunityTechaid/techaid-dashboard/issues/291)) ([#335](https://github.com/CommunityTechaid/techaid-dashboard/issues/335)) ([03d184c](https://github.com/CommunityTechaid/techaid-dashboard/commit/03d184cbc0f15315954458ad6c3289ebaa1a7aad))
* devices search accepts ID lists separated by new lines or spaces ([#349](https://github.com/CommunityTechaid/techaid-dashboard/issues/349)) ([b4b6b15](https://github.com/CommunityTechaid/techaid-dashboard/commit/b4b6b155ea1e30aefe8c2dbfefcf9d5ec0a8b9ee)), closes [#348](https://github.com/CommunityTechaid/techaid-dashboard/issues/348)
* Distributions prepped ticks show blue again instead of greyed out ([#361](https://github.com/CommunityTechaid/techaid-dashboard/issues/361)) ([16bea0d](https://github.com/CommunityTechaid/techaid-dashboard/commit/16bea0dd5afd12215e1c1cc18908eace1899fd12))
* donor page no longer crashes for a donor with no parent donor ([#364](https://github.com/CommunityTechaid/techaid-dashboard/issues/364)) ([cf939a3](https://github.com/CommunityTechaid/techaid-dashboard/commit/cf939a34b7a8d485cc1120b7c79fc26f11964c36))
* hide the non-functional search box on role and user detail tables ([#351](https://github.com/CommunityTechaid/techaid-dashboard/issues/351)) ([440174b](https://github.com/CommunityTechaid/techaid-dashboard/commit/440174b72f2974579bda1a8c4f52334d8d225d72)), closes [#350](https://github.com/CommunityTechaid/techaid-dashboard/issues/350)
* organisation History tab reloads after every save, not just the first ([#347](https://github.com/CommunityTechaid/techaid-dashboard/issues/347)) ([f8ff0e1](https://github.com/CommunityTechaid/techaid-dashboard/commit/f8ff0e1eef232ef3be1bf4b418e4a53d4919c7b0))
* post title and slug are required when editing a post ([#384](https://github.com/CommunityTechaid/techaid-dashboard/issues/384)) ([ca9aa55](https://github.com/CommunityTechaid/techaid-dashboard/commit/ca9aa55547bec3d462fc65cc0307ef1d43b3da67))
* public pages retry once without the token after a 401 ([#391](https://github.com/CommunityTechaid/techaid-dashboard/issues/391)) ([#395](https://github.com/CommunityTechaid/techaid-dashboard/issues/395)) ([4bc372b](https://github.com/CommunityTechaid/techaid-dashboard/commit/4bc372bdeb1e762159d1d08715dd36e778e251b7))
* public request form retries when the API is waking up ([#403](https://github.com/CommunityTechaid/techaid-dashboard/issues/403)) ([53b0191](https://github.com/CommunityTechaid/techaid-dashboard/commit/53b0191798517adbffcd6e85285131839b9f6f81))
* referee contact requires a referring organisation before saving ([#373](https://github.com/CommunityTechaid/techaid-dashboard/issues/373)) ([#376](https://github.com/CommunityTechaid/techaid-dashboard/issues/376)) ([10b542b](https://github.com/CommunityTechaid/techaid-dashboard/commit/10b542b460766aa0599942c616e2164aff206100))
* referee delete confirmation names the referee ([#368](https://github.com/CommunityTechaid/techaid-dashboard/issues/368)) ([ee39c45](https://github.com/CommunityTechaid/techaid-dashboard/commit/ee39c45f8df838ddc43ca3db284f7361349b92d0))
* referee email is required before saving ([#383](https://github.com/CommunityTechaid/techaid-dashboard/issues/383)) ([8048115](https://github.com/CommunityTechaid/techaid-dashboard/commit/8048115a400b3b185b90a0531bd8752e16c01d58))
* remove the dead phone-only search icon from the header ([#374](https://github.com/CommunityTechaid/techaid-dashboard/issues/374)) ([02c0ec7](https://github.com/CommunityTechaid/techaid-dashboard/commit/02c0ec78d7b60d58d0c100c899552b2bcb5be36c))
* replace the Quill editor with plain HTML editing for CMS posts ([#342](https://github.com/CommunityTechaid/techaid-dashboard/issues/342)) ([060a46c](https://github.com/CommunityTechaid/techaid-dashboard/commit/060a46c9ea23650555af8edace73331ad2490840)), closes [#118](https://github.com/CommunityTechaid/techaid-dashboard/issues/118)
* send staff with an expired session to login instead of failing silently ([#378](https://github.com/CommunityTechaid/techaid-dashboard/issues/378)) ([#380](https://github.com/CommunityTechaid/techaid-dashboard/issues/380)) ([b873bed](https://github.com/CommunityTechaid/techaid-dashboard/commit/b873beddd56c10fca3974d34ceff7720c59c447c))
* show an inline message when the requested device type is not currently offered ([#388](https://github.com/CommunityTechaid/techaid-dashboard/issues/388)) ([f316ecb](https://github.com/CommunityTechaid/techaid-dashboard/commit/f316ecb75f9f89a5418888b43dccb307db96c30b))
* tell the requester their request was saved when the equalities form cannot load ([#377](https://github.com/CommunityTechaid/techaid-dashboard/issues/377)) ([dd77d41](https://github.com/CommunityTechaid/techaid-dashboard/commit/dd77d41da717eefa4c0f2be467f9a0e8bd0b76fb))
* the posts pages require the content permission, like the menu link does ([#389](https://github.com/CommunityTechaid/techaid-dashboard/issues/389)) ([e34ecbc](https://github.com/CommunityTechaid/techaid-dashboard/commit/e34ecbc224fb205c36863f3e772f698d552ff71e))


### Performance Improvements

* drop dead polyfills, bootstrap.js and unused CSS; load Typeform only on the request form ([#371](https://github.com/CommunityTechaid/techaid-dashboard/issues/371)) ([14ef464](https://github.com/CommunityTechaid/techaid-dashboard/commit/14ef464a0019bd0d871f924bb759ac11abddbc3a))
* lazy-load Application Insights, drop the unused animations engine; report Angular errors to Azure ([#372](https://github.com/CommunityTechaid/techaid-dashboard/issues/372)) ([feae8ea](https://github.com/CommunityTechaid/techaid-dashboard/commit/feae8eace3e0ac9bf2d352a469013888e2e3f32c))
* register Formly types per route instead of at bootstrap ([#382](https://github.com/CommunityTechaid/techaid-dashboard/issues/382)) ([ff50e9e](https://github.com/CommunityTechaid/techaid-dashboard/commit/ff50e9e10beb4c8920449b1cb7a581bf94a4965f))


### Code Refactoring

* component state as signals, most components on OnPush ([#367](https://github.com/CommunityTechaid/techaid-dashboard/issues/367)) ([0886d5a](https://github.com/CommunityTechaid/techaid-dashboard/commit/0886d5a74ceb2c8724e2a80b0712e35d201a8643))
* native table shell, piloted on role-index ([#341](https://github.com/CommunityTechaid/techaid-dashboard/issues/341)) ([e780854](https://github.com/CommunityTechaid/techaid-dashboard/commit/e7808546fe2b09651a05a3f2e77b7923b4292ee4))
* native tables for audit, users-admin, posts and dashboard ([#344](https://github.com/CommunityTechaid/techaid-dashboard/issues/344)) ([4cb5571](https://github.com/CommunityTechaid/techaid-dashboard/commit/4cb55713ad6f7f9203c4a1565769db4f9f1a4739))
* native tables for Distributions & Deliveries and the devices list ([#352](https://github.com/CommunityTechaid/techaid-dashboard/issues/352)) ([dd6954b](https://github.com/CommunityTechaid/techaid-dashboard/commit/dd6954b874ee6c28d885b7a9e12005c73b7b21c2))
* native tables for organisations, donors, requests and kit sub-tables ([#346](https://github.com/CommunityTechaid/techaid-dashboard/issues/346)) ([be46960](https://github.com/CommunityTechaid/techaid-dashboard/commit/be4696032548b64a2d898ee99947013b455dab7c))
* remove jQuery and DataTables now every table is native ([#354](https://github.com/CommunityTechaid/techaid-dashboard/issues/354)) ([f8f5093](https://github.com/CommunityTechaid/techaid-dashboard/commit/f8f509323fac2afb9389b1b7a73550cb90114b4a))
* run the dashboard zoneless and drop zone.js ([#363](https://github.com/CommunityTechaid/techaid-dashboard/issues/363)) ([ef22b62](https://github.com/CommunityTechaid/techaid-dashboard/commit/ef22b62c82495794aebc2fde12a2572397176c0b)), closes [#115](https://github.com/CommunityTechaid/techaid-dashboard/issues/115)
* use Bootstrap 5 class names in templates (no visual change) ([#396](https://github.com/CommunityTechaid/techaid-dashboard/issues/396)) ([55de089](https://github.com/CommunityTechaid/techaid-dashboard/commit/55de089e4b614a771ccea8ee6f2e9e07184a69d1))
* zoneless-safe repaints across components, zone.js still on ([#362](https://github.com/CommunityTechaid/techaid-dashboard/issues/362)) ([eaa4786](https://github.com/CommunityTechaid/techaid-dashboard/commit/eaa47865329f139a5e1453dbadf5d0c1fa802e8b))

## [2.3.0](https://github.com/CommunityTechaid/techaid-dashboard/compare/v2.2.0...v2.3.0) (2026-11-10)


### Features

* D&D hides on-hold by default; Failed/On hold buttons add to the week ([#322](https://github.com/CommunityTechaid/techaid-dashboard/issues/322)) ([916f65e](https://github.com/CommunityTechaid/techaid-dashboard/commit/916f65ead7ba12fe104733639fb52e8ecb23f3af))


### Bug Fixes

* device list Reset clears the filters ([#76](https://github.com/CommunityTechaid/techaid-dashboard/issues/76)) ([#321](https://github.com/CommunityTechaid/techaid-dashboard/issues/321)) ([c8e3c11](https://github.com/CommunityTechaid/techaid-dashboard/commit/c8e3c11b499160d13da823ca421aafa95f4b9e93))
* notes list refreshes in place after a delete ([#62](https://github.com/CommunityTechaid/techaid-dashboard/issues/62)) ([#323](https://github.com/CommunityTechaid/techaid-dashboard/issues/323)) ([261d58a](https://github.com/CommunityTechaid/techaid-dashboard/commit/261d58aa52b046a480d84ee4437ccf25537d0fff))
* show delivery configuration changes in the History tab ([#320](https://github.com/CommunityTechaid/techaid-dashboard/issues/320)) ([9e90e36](https://github.com/CommunityTechaid/techaid-dashboard/commit/9e90e36400e8cdfa286cba6adbb4f8cea867b8e9))

## [2.2.0](https://github.com/CommunityTechaid/techaid-dashboard/compare/v2.1.1...v2.2.0) (2026-11-09)


### Features

* **auth:** split write permissions on request/referee pages ([#233](https://github.com/CommunityTechaid/techaid-dashboard/issues/233)) ([#286](https://github.com/CommunityTechaid/techaid-dashboard/issues/286)) ([c069ff9](https://github.com/CommunityTechaid/techaid-dashboard/commit/c069ff951f6a3e869fdd19edfcd6a9dc5d1ca3ac))
* change history for Admin Panel settings ([#273](https://github.com/CommunityTechaid/techaid-dashboard/issues/273)) ([#275](https://github.com/CommunityTechaid/techaid-dashboard/issues/275)) ([6fa1026](https://github.com/CommunityTechaid/techaid-dashboard/commit/6fa102682db5d5ca68698469fca84493d24e6e1c))
* **delivery:** admin exception bookings on the Delivery Slots tab (techaid-server[#73](https://github.com/CommunityTechaid/techaid-dashboard/issues/73)) ([#298](https://github.com/CommunityTechaid/techaid-dashboard/issues/298)) ([dca1f3e](https://github.com/CommunityTechaid/techaid-dashboard/commit/dca1f3eda10f6289ea93193d93e3e7a1a34f152c))
* gate request/referee read & delete UI on split permissions ([#288](https://github.com/CommunityTechaid/techaid-dashboard/issues/288)) ([#293](https://github.com/CommunityTechaid/techaid-dashboard/issues/293)) ([cc62a1b](https://github.com/CommunityTechaid/techaid-dashboard/commit/cc62a1b41a8a28bd75ca355de773c23ff8a44628))
* **kits:** stop requesting and sending kit attributes (techaid-server[#151](https://github.com/CommunityTechaid/techaid-dashboard/issues/151)) ([#295](https://github.com/CommunityTechaid/techaid-dashboard/issues/295)) ([8b1edb2](https://github.com/CommunityTechaid/techaid-dashboard/commit/8b1edb2cb425fddf222167c7831b642ca62790e5))
* **permissions:** referee picker and request-form hint without read:organisations ([#345](https://github.com/CommunityTechaid/techaid-dashboard/issues/345)) ([#306](https://github.com/CommunityTechaid/techaid-dashboard/issues/306)) ([71e3389](https://github.com/CommunityTechaid/techaid-dashboard/commit/71e33894890e230ce8ac5448ce0b0000c0b28d60))
* put D&D filters and the active tab in the URL ([#282](https://github.com/CommunityTechaid/techaid-dashboard/issues/282)) ([#310](https://github.com/CommunityTechaid/techaid-dashboard/issues/310)) ([bf35c4b](https://github.com/CommunityTechaid/techaid-dashboard/commit/bf35c4b3c717cf5f3ccae20bc4688a645b43abd9))
* read-only request form without write:requests ([#287](https://github.com/CommunityTechaid/techaid-dashboard/issues/287)) ([#290](https://github.com/CommunityTechaid/techaid-dashboard/issues/290)) ([de11acc](https://github.com/CommunityTechaid/techaid-dashboard/commit/de11acc675b526ede5c5d8efeb8399a8d49b273f))
* show request cap before the form ([#279](https://github.com/CommunityTechaid/techaid-dashboard/issues/279)) ([#289](https://github.com/CommunityTechaid/techaid-dashboard/issues/289)) ([b434589](https://github.com/CommunityTechaid/techaid-dashboard/commit/b434589c0b07ee2e293a6f02dcb5821344d7ef07))


### Bug Fixes

* D&D device-type filter ORs the ticked types; OTHER kits are counted ([#291](https://github.com/CommunityTechaid/techaid-dashboard/issues/291)) ([#312](https://github.com/CommunityTechaid/techaid-dashboard/issues/312)) ([231a8c8](https://github.com/CommunityTechaid/techaid-dashboard/commit/231a8c81899865abb2a347fbcfd93b7c2eb611d5))
* D&D display fixes and dead-code removal ([#284](https://github.com/CommunityTechaid/techaid-dashboard/issues/284), [#285](https://github.com/CommunityTechaid/techaid-dashboard/issues/285)) ([#307](https://github.com/CommunityTechaid/techaid-dashboard/issues/307)) ([70a05b9](https://github.com/CommunityTechaid/techaid-dashboard/commit/70a05b986113b9a82fdf39e306437239b0c36f3e))
* Delivery Slots CSV export no longer includes deleted bookings ([#281](https://github.com/CommunityTechaid/techaid-dashboard/issues/281)) ([#305](https://github.com/CommunityTechaid/techaid-dashboard/issues/305)) ([81f132a](https://github.com/CommunityTechaid/techaid-dashboard/commit/81f132aa3808492377e22ab6af7158dfe0f98928))
* Delivery Slots tab wording, Refresh button, load on first open ([#283](https://github.com/CommunityTechaid/techaid-dashboard/issues/283)) ([#308](https://github.com/CommunityTechaid/techaid-dashboard/issues/308)) ([35b28c3](https://github.com/CommunityTechaid/techaid-dashboard/commit/35b28c33127b43f7e3d55e9a7afa7c4ff5acab63))
* **e2e:** restore authenticateWithPermissions as an alias of loginWith ([#304](https://github.com/CommunityTechaid/techaid-dashboard/issues/304)) ([106a555](https://github.com/CommunityTechaid/techaid-dashboard/commit/106a555437e313b77d1b5aa507fbba165dafe744))
* hide delivery booking Delete without write:organisations ([#294](https://github.com/CommunityTechaid/techaid-dashboard/issues/294)) ([#297](https://github.com/CommunityTechaid/techaid-dashboard/issues/297)) ([585f7e1](https://github.com/CommunityTechaid/techaid-dashboard/commit/585f7e127d98156ffdb2ecba3c939f670799e4d7))
* keep D&D quick filters and Filter-window filters consistent ([#280](https://github.com/CommunityTechaid/techaid-dashboard/issues/280)) ([#309](https://github.com/CommunityTechaid/techaid-dashboard/issues/309)) ([2ac0c65](https://github.com/CommunityTechaid/techaid-dashboard/commit/2ac0c65f9e4443685490b96a556e2df581590fa6))
* **search:** write search ORs so they mean the same under correct OR grouping (techaid-server[#169](https://github.com/CommunityTechaid/techaid-dashboard/issues/169)) ([#303](https://github.com/CommunityTechaid/techaid-dashboard/issues/303)) ([5afeffd](https://github.com/CommunityTechaid/techaid-dashboard/commit/5afeffda6462df3ac2d1dcbf4d4046f472d8b8f3))

## [2.1.1](https://github.com/CommunityTechaid/techaid-dashboard/compare/v2.1.0...v2.1.1) (2026-11-03)


### Bug Fixes

* **csp:** replace inline onclick on read-only checkboxes with a click binding ([#272](https://github.com/CommunityTechaid/techaid-dashboard/issues/272)) ([868d677](https://github.com/CommunityTechaid/techaid-dashboard/commit/868d6772f37bb6794fad66b7181b43d77f34b472))
* **feature-flags:** label membership-support and hide flags that are permanently on ([#271](https://github.com/CommunityTechaid/techaid-dashboard/issues/271)) ([b4dce1d](https://github.com/CommunityTechaid/techaid-dashboard/commit/b4dce1d9c1112e61342d4272e2f4bf465fcdc8a8))
* **membership:** hide the paid-only date fields for free organisations under the production CSP ([#267](https://github.com/CommunityTechaid/techaid-dashboard/issues/267)) ([0c08f6c](https://github.com/CommunityTechaid/techaid-dashboard/commit/0c08f6cbc21370d8d772c2e218954b3465b7aa0c))

## [2.1.0](https://github.com/CommunityTechaid/techaid-dashboard/compare/v2.0.1...v2.1.0) (2026-11-02)


### Features

* membership end date and expiry; free tier uses the 1 February year ([#259](https://github.com/CommunityTechaid/techaid-dashboard/issues/259)) ([2bd53e2](https://github.com/CommunityTechaid/techaid-dashboard/commit/2bd53e229422a49599e9d5ff2f28e6cc68c3a0fe))
* membership tiers, yearly allowance and contacts (behind membership-support flag) ([#257](https://github.com/CommunityTechaid/techaid-dashboard/issues/257)) ([05cdee2](https://github.com/CommunityTechaid/techaid-dashboard/commit/05cdee2f4573a759bb1ec19b958df3ec7ece16ba))


### Bug Fixes

* **auth:** log in through a separate Auth0 client outside production ([#263](https://github.com/CommunityTechaid/techaid-dashboard/issues/263)) ([f02088e](https://github.com/CommunityTechaid/techaid-dashboard/commit/f02088e2150acdac220a26ea5d859068f5c767ad))

## [2.0.1](https://github.com/CommunityTechaid/techaid-dashboard/compare/v2.0.0...v2.0.1) (2026-10-27)


### Bug Fixes

* **deps:** bump Angular to 22.2.1 for router CVEs ([#239](https://github.com/CommunityTechaid/techaid-dashboard/issues/239)) ([d43a184](https://github.com/CommunityTechaid/techaid-dashboard/commit/d43a184e8f5566451b4cf8b3cd866baf676f5bd4))

## [2.0.0](https://github.com/CommunityTechaid/techaid-dashboard/compare/v1.7.0...v2.0.0) (2026-10-14)


### ⚠ BREAKING CHANGES

* upgrade to Angular 22 and complete the 2026 digital hygiene pass ([#218](https://github.com/CommunityTechaid/techaid-dashboard/issues/218))

### Features

* upgrade to Angular 22 and complete the 2026 digital hygiene pass ([#218](https://github.com/CommunityTechaid/techaid-dashboard/issues/218)) ([066e156](https://github.com/CommunityTechaid/techaid-dashboard/commit/066e1566915de21addec49f631804409cfd39c10))


### Bug Fixes

* drop "Referee:" prefix from receipt contact name ([#229](https://github.com/CommunityTechaid/techaid-dashboard/issues/229)) ([12a861d](https://github.com/CommunityTechaid/techaid-dashboard/commit/12a861d1dc8211ca1a64f348e1c0426152404ccc))
* removing a direct permission from a user always failed; drop GraphQL ops the server doesn't have ([#228](https://github.com/CommunityTechaid/techaid-dashboard/issues/228)) ([5c8429b](https://github.com/CommunityTechaid/techaid-dashboard/commit/5c8429bd4c524de45c4568cc70f23cdd2927758f))
* stale table search results, Devices-tab search by id, frozen Formly models ([#222](https://github.com/CommunityTechaid/techaid-dashboard/issues/222)) ([2e14ab1](https://github.com/CommunityTechaid/techaid-dashboard/commit/2e14ab1801f59386ee29344812981654b3065b5e))
* TPM Version edit on device record failed to save ([#224](https://github.com/CommunityTechaid/techaid-dashboard/issues/224)) ([762defc](https://github.com/CommunityTechaid/techaid-dashboard/commit/762defc2239cf4334e1bc1cfa376c96352034abf))


### Performance Improvements

* prune FontAwesome CSS, reset JS budget, cross-browser UAT suite, robust CSP probe ([#223](https://github.com/CommunityTechaid/techaid-dashboard/issues/223)) ([5aee48d](https://github.com/CommunityTechaid/techaid-dashboard/commit/5aee48d9a053d6dcc160ce8d061ee2dbaa8abfb9))

## [1.7.0](https://github.com/CommunityTechaid/techaid-dashboard/compare/v1.6.1...v1.7.0) (2026-09-15)


### Features

* **scanner:** replace the printed mode cards with a note for every scan ([#214](https://github.com/CommunityTechaid/techaid-dashboard/issues/214)) ([152f4a3](https://github.com/CommunityTechaid/techaid-dashboard/commit/152f4a3d152f6a51a702ae1c067bce8b838e965f))


### Bug Fixes

* **delivery:** use Jane Doe as the name placeholder example ([#216](https://github.com/CommunityTechaid/techaid-dashboard/issues/216)) ([62cbb17](https://github.com/CommunityTechaid/techaid-dashboard/commit/62cbb171dc7a21b3ea575a6a2c773a27ba0626af))

## [1.6.1](https://github.com/CommunityTechaid/techaid-dashboard/compare/v1.6.0...v1.6.1) (2026-09-10)


### Bug Fixes

* **request:** drop "only" from the borough availability note ([#212](https://github.com/CommunityTechaid/techaid-dashboard/issues/212)) ([2e8dee4](https://github.com/CommunityTechaid/techaid-dashboard/commit/2e8dee43a1924fbdba58a0435adbad1d93afbc67))

## [1.6.0](https://github.com/CommunityTechaid/techaid-dashboard/compare/v1.5.0...v1.6.0) (2026-09-03)


### Features

* **delivery:** booking form address split and driver-schedule CSV export ([#205](https://github.com/CommunityTechaid/techaid-dashboard/issues/205)) ([21ac1a9](https://github.com/CommunityTechaid/techaid-dashboard/commit/21ac1a973eec797a4555d0c9b232fe4e26571016))
* **delivery:** out-of-area address warning, admin flag, and export date/status fixes ([69f5724](https://github.com/CommunityTechaid/techaid-dashboard/commit/69f57248d74d735b20f6fc549549079a75e957d9))
* **delivery:** request-ID-first booking flow, borough delivery days, icon and sub-text removal ([#202](https://github.com/CommunityTechaid/techaid-dashboard/issues/202)) ([89af2de](https://github.com/CommunityTechaid/techaid-dashboard/commit/89af2de590e0070ddcf781b5eca3e369aa5ca65c))
* **delivery:** warn on out-of-area delivery addresses and flag them for admins ([d0505d0](https://github.com/CommunityTechaid/techaid-dashboard/commit/d0505d08f8d483b990c874f044b73f83b0821079))


### Bug Fixes

* **delivery:** London-local export dates and an Arranged-only status filter ([8ead8f8](https://github.com/CommunityTechaid/techaid-dashboard/commit/8ead8f8dea4389a456b1f19e5822f20b34b4c9fd))
* **request-booking:** the Request Booking 2.0 feedback round ([#204](https://github.com/CommunityTechaid/techaid-dashboard/issues/204)) ([80def6c](https://github.com/CommunityTechaid/techaid-dashboard/commit/80def6cf0708af3da79f886b848dafeb6e25eed3))

## [1.5.0](https://github.com/CommunityTechaid/techaid-dashboard/compare/v1.4.2...v1.5.0) (2026-08-22)


### Features

* **delivery:** the UAT feedback round on the delivery booking system ([#198](https://github.com/CommunityTechaid/techaid-dashboard/issues/198)) ([fd2f720](https://github.com/CommunityTechaid/techaid-dashboard/commit/fd2f7200f6c1342281a5f9e431dd5713e6792481))


### Bug Fixes

* **delivery:** UK dates and unclipped controls on the delivery booking admin ([#200](https://github.com/CommunityTechaid/techaid-dashboard/issues/200)) ([ad64da9](https://github.com/CommunityTechaid/techaid-dashboard/commit/ad64da9310f81f31182cb9b51627b2d0e0424ac7))

## [1.4.2](https://github.com/CommunityTechaid/techaid-dashboard/compare/v1.4.1...v1.4.2) (2026-08-20)


### Bug Fixes

* **errors:** read Apollo v4 errors, so failures name themselves again ([#196](https://github.com/CommunityTechaid/techaid-dashboard/issues/196)) ([e98c95d](https://github.com/CommunityTechaid/techaid-dashboard/commit/e98c95d69e828e0fe1081e69d081631169eabe89))

## [1.4.1](https://github.com/CommunityTechaid/techaid-dashboard/compare/v1.4.0...v1.4.1) (2026-08-20)


### Bug Fixes

* **devices:** restore the device request filter pickers on the device list ([#195](https://github.com/CommunityTechaid/techaid-dashboard/issues/195)) ([6ebf5e6](https://github.com/CommunityTechaid/techaid-dashboard/commit/6ebf5e64194f8acc64833f544d2df79a500cb9ad))
* **devices:** restore the device request picker on the device page ([#193](https://github.com/CommunityTechaid/techaid-dashboard/issues/193)) ([13ca029](https://github.com/CommunityTechaid/techaid-dashboard/commit/13ca029b7e85227a828eb9414ad100905060059a))

## [1.4.0](https://github.com/CommunityTechaid/techaid-dashboard/compare/v1.3.6...v1.4.0) (2026-08-18)


### Features

* **admin:** borough availability tab, and one read path for the availability rule ([#179](https://github.com/CommunityTechaid/techaid-dashboard/issues/179)) ([23364a7](https://github.com/CommunityTechaid/techaid-dashboard/commit/23364a7eba50a6c12a2fd2e9c3a27729c943fb3c))
* **admin:** make every feature flag interpretable on the admin page ([#174](https://github.com/CommunityTechaid/techaid-dashboard/issues/174)) ([a4da006](https://github.com/CommunityTechaid/techaid-dashboard/commit/a4da006f80d8d613f4ebe40bd5dad70723356c63))
* **admin:** merge Application Configuration into the availability grid ([#189](https://github.com/CommunityTechaid/techaid-dashboard/issues/189)) ([3d82d8f](https://github.com/CommunityTechaid/techaid-dashboard/commit/3d82d8facfb223013642fb6ee90aab39b2a742b6))
* **devices:** hide automated rewrites from the device history ([#192](https://github.com/CommunityTechaid/techaid-dashboard/issues/192)) ([17d339d](https://github.com/CommunityTechaid/techaid-dashboard/commit/17d339d8477f1ec5f267a026ce66027185a19b45))
* **flags:** wire the Tower Hamlets epic flags, and fix the out-of-area page never rendering ([#177](https://github.com/CommunityTechaid/techaid-dashboard/issues/177)) ([#181](https://github.com/CommunityTechaid/techaid-dashboard/issues/181)) ([6240d48](https://github.com/CommunityTechaid/techaid-dashboard/commit/6240d4826db7107da600c92044344260f05c24c0))
* postcode-first ward lookup in the device request flow ([#178](https://github.com/CommunityTechaid/techaid-dashboard/issues/178)) ([f5f81db](https://github.com/CommunityTechaid/techaid-dashboard/commit/f5f81db8c0d7b14afcc590720df5bf485ff8ebae))
* **requests:** borough column and filter on the device request list ([#180](https://github.com/CommunityTechaid/techaid-dashboard/issues/180)) ([fd21d4c](https://github.com/CommunityTechaid/techaid-dashboard/commit/fd21d4c5a91aad796f08adb3556f29dc8487cccc))


### Bug Fixes

* **admin:** drop all-in-ones and other from the borough matrix ([#188](https://github.com/CommunityTechaid/techaid-dashboard/issues/188)) ([80db50a](https://github.com/CommunityTechaid/techaid-dashboard/commit/80db50aa7572ab4698621c52d3ee83797dabca5b))
* **e2e:** stop bugs.spec assuming which ward lookup is live ([#187](https://github.com/CommunityTechaid/techaid-dashboard/issues/187)) ([5202619](https://github.com/CommunityTechaid/techaid-dashboard/commit/52026192fc982c3154c8f6dcaaa18eeb93b51e63))

## [1.3.6](https://github.com/CommunityTechaid/techaid-dashboard/compare/v1.3.5...v1.3.6) (2026-08-13)


### Bug Fixes

* **ci:** bound the shipped-label commit range by the previous deploy tag ([#172](https://github.com/CommunityTechaid/techaid-dashboard/issues/172)) ([3beeb64](https://github.com/CommunityTechaid/techaid-dashboard/commit/3beeb64f396877783cbd67d9c6fceb213d1f7350))
* **ci:** make every deploy dev-based and stop shipping a stale version stamp ([#173](https://github.com/CommunityTechaid/techaid-dashboard/issues/173)) ([6f0302e](https://github.com/CommunityTechaid/techaid-dashboard/commit/6f0302ec2ef3789f86d7441baa5302e255ea5c1d))
* **ci:** tag and version the commit that was deployed, not the dispatch ref ([#166](https://github.com/CommunityTechaid/techaid-dashboard/issues/166)) ([8f4d656](https://github.com/CommunityTechaid/techaid-dashboard/commit/8f4d65694c7674fd0a452919fdc629c5c871dfdb))

## [1.3.5](https://github.com/CommunityTechaid/techaid-dashboard/compare/v1.3.4...v1.3.5) (2026-08-13)


### Bug Fixes

* allow js.monitor.azure.com in CSP connect-src ([#167](https://github.com/CommunityTechaid/techaid-dashboard/issues/167)) ([10b2b17](https://github.com/CommunityTechaid/techaid-dashboard/commit/10b2b1739e199bc392b76242722726ea3a0edbf7))
* **delivery-booking:** send ctaReference as a numeric device request id ([#133](https://github.com/CommunityTechaid/techaid-dashboard/issues/133)) ([#170](https://github.com/CommunityTechaid/techaid-dashboard/issues/170)) ([08b7d7a](https://github.com/CommunityTechaid/techaid-dashboard/commit/08b7d7a789f9dc785eb35351dd21bcf24c5fe6da))

## [1.3.4](https://github.com/CommunityTechaid/techaid-dashboard/compare/v1.3.3...v1.3.4) (2026-07-29)


### Bug Fixes

* stop the Apollo auth link downgrading staff requests to anonymous ([#164](https://github.com/CommunityTechaid/techaid-dashboard/issues/164)) ([056cd7a](https://github.com/CommunityTechaid/techaid-dashboard/commit/056cd7a75f4a473f45ac8567c2e79fd45d1b1c34))

## [1.3.3](https://github.com/CommunityTechaid/techaid-dashboard/compare/v1.3.2...v1.3.3) (2026-07-27)


### Bug Fixes

* **ci:** use npm install in deploy-prod so production deploys can run ([#155](https://github.com/CommunityTechaid/techaid-dashboard/issues/155)) ([195b6e5](https://github.com/CommunityTechaid/techaid-dashboard/commit/195b6e578930fbe4aa9372c477c311fd648c1f2e))
* stop bouncing anonymous visitors to Auth0 on the public request form ([#159](https://github.com/CommunityTechaid/techaid-dashboard/issues/159)) ([709835b](https://github.com/CommunityTechaid/techaid-dashboard/commit/709835bc94233884fd6b510057a3e36d7ad70e10))

## [1.3.2](https://github.com/CommunityTechaid/techaid-dashboard/compare/v1.3.1...v1.3.2) (2026-07-22)


### Bug Fixes

* stop the landing page firing findAll before a token exists ([#153](https://github.com/CommunityTechaid/techaid-dashboard/issues/153)) ([590c630](https://github.com/CommunityTechaid/techaid-dashboard/commit/590c630aa476b69b4913cd4a305e15e63b7a296e))

## [1.3.1](https://github.com/CommunityTechaid/techaid-dashboard/compare/v1.3.0...v1.3.1) (2026-07-21)


### Bug Fixes

* DEVREQ-B1 toggle crash + device-intake search-index flake ([#150](https://github.com/CommunityTechaid/techaid-dashboard/issues/150)) ([dde9856](https://github.com/CommunityTechaid/techaid-dashboard/commit/dde985615ce88c7543275460043ef92faf0211da))
* **e2e:** drop inferrable type annotation on sampleEmail domain param ([#149](https://github.com/CommunityTechaid/techaid-dashboard/issues/149)) ([08923a3](https://github.com/CommunityTechaid/techaid-dashboard/commit/08923a3da39e9f2daa33814b5f185c5c48a1b8e6))
* **e2e:** force the index search to re-run when retrying after create ([#152](https://github.com/CommunityTechaid/techaid-dashboard/issues/152)) ([b62e7cd](https://github.com/CommunityTechaid/techaid-dashboard/commit/b62e7cdfcd5b6025672d0062f2b18ecdfb561b55))

## [1.3.0](https://github.com/CommunityTechaid/techaid-dashboard/compare/v1.2.0...v1.3.0) (2026-07-21)


### Features

* bench Update Scanner for scan-driven device status updates ([#145](https://github.com/CommunityTechaid/techaid-dashboard/issues/145)) ([ffcb7c4](https://github.com/CommunityTechaid/techaid-dashboard/commit/ffcb7c460a1897a2aacc9cfad05fd64aaceac672))


### Bug Fixes

* **e2e:** generate valid referee emails for device-request fixtures ([#147](https://github.com/CommunityTechaid/techaid-dashboard/issues/147)) ([0c497b9](https://github.com/CommunityTechaid/techaid-dashboard/commit/0c497b97a88bef6314d1268e82d7a02582f5d660))

## [1.2.0](https://github.com/CommunityTechaid/techaid-dashboard/compare/v1.1.0...v1.2.0) (2026-07-21)


### Features

* admin delete button for delivery bookings ([0487b1f](https://github.com/CommunityTechaid/techaid-dashboard/commit/0487b1fbb0358a8dc43ac615e9f9ddacd0646395))
* admin delete button for delivery bookings ([c9ad0a2](https://github.com/CommunityTechaid/techaid-dashboard/commit/c9ad0a2b0500e7306e3c505d0cbaa89600b11f61))
* Feature Flags as an Admin Panel tab + preserve delivery-booking design refs ([#127](https://github.com/CommunityTechaid/techaid-dashboard/issues/127)) ([d60f82e](https://github.com/CommunityTechaid/techaid-dashboard/commit/d60f82e26bcb6cc36358a539515c2b30abe08196))
* feature-flag gating, delivery-slots admin tab, UAT banner & clean public link ([#126](https://github.com/CommunityTechaid/techaid-dashboard/issues/126)) ([8c1ad5d](https://github.com/CommunityTechaid/techaid-dashboard/commit/8c1ad5d96d95441e63a6eae98e1d01f090023bcb))
* host public device-delivery booking page ([#124](https://github.com/CommunityTechaid/techaid-dashboard/issues/124)) ([31d5bba](https://github.com/CommunityTechaid/techaid-dashboard/commit/31d5bba44c286fcf9c62b14378dcac829df3f1f2))
* loading spinner + retry on delivery-booking availability ([a5aa9cb](https://github.com/CommunityTechaid/techaid-dashboard/commit/a5aa9cb6aba1ed722f1a368e25a77bbc4604449f))
* loading spinner + retry on delivery-booking availability ([#130](https://github.com/CommunityTechaid/techaid-dashboard/issues/130)) ([8dcee83](https://github.com/CommunityTechaid/techaid-dashboard/commit/8dcee8383e24462812174dda981d2e1e8706b43b))
* Places autocomplete on the delivery booking address ([7b29f8b](https://github.com/CommunityTechaid/techaid-dashboard/commit/7b29f8b38fd327296284c1991991f69e4720668a))
* Places autocomplete on the delivery booking address ([1916469](https://github.com/CommunityTechaid/techaid-dashboard/commit/19164697f01f27898ebf9e3cb88fd47e64dbf474))
* promote Delivery Booking to a top-level "(Public-facing)" header link ([#128](https://github.com/CommunityTechaid/techaid-dashboard/issues/128)) ([e134f28](https://github.com/CommunityTechaid/techaid-dashboard/commit/e134f28ceee1cfdfdb3b9a66aa529b0e0ae6224e))
* scan-driven device prep mode prototype (behind feature flag) ([#143](https://github.com/CommunityTechaid/techaid-dashboard/issues/143)) ([e966446](https://github.com/CommunityTechaid/techaid-dashboard/commit/e966446b3f4fd89cb8f2f8a61a683d48e016e6f3))
* search devices by a pasted list of CTA IDs and guard bulk updates ([#144](https://github.com/CommunityTechaid/techaid-dashboard/issues/144)) ([69cb221](https://github.com/CommunityTechaid/techaid-dashboard/commit/69cb22179e1975b6fd06a4a3494ff2a287703edf))
* set production Turnstile site key ([21f5760](https://github.com/CommunityTechaid/techaid-dashboard/commit/21f57603346fa62a525afeb49983ef38d082bf9f))
* set production Turnstile site key ([1e10074](https://github.com/CommunityTechaid/techaid-dashboard/commit/1e100749e905eb3847d0af6d7f25f87be9059343))
* Turnstile widget on the delivery booking form ([96dcf73](https://github.com/CommunityTechaid/techaid-dashboard/commit/96dcf73a31346b363cc58710fc130260f972c680))
* Turnstile widget on the delivery booking form ([e305675](https://github.com/CommunityTechaid/techaid-dashboard/commit/e305675c771cebbb98e22fd8c48e05e1c96b4a56))
* unmatched CTA reference badge on Delivery Slots ([2793009](https://github.com/CommunityTechaid/techaid-dashboard/commit/27930098d5af346271782f72fedf3cc85095a35d))
* unmatched CTA reference badge on Delivery Slots ([02f3264](https://github.com/CommunityTechaid/techaid-dashboard/commit/02f326402e04f6cb4438133bf2f00b0e6cc63ba3))


### Bug Fixes

* surface real booking errors for expected failures ([7d169af](https://github.com/CommunityTechaid/techaid-dashboard/commit/7d169af64b6e18ec93ca294d65cabf915181466e))
* surface real booking errors for expected failures ([1dfdf1d](https://github.com/CommunityTechaid/techaid-dashboard/commit/1dfdf1d13e8aa5a8853c11d0ff59251604ef0d2d))

## [1.1.0](https://github.com/CommunityTechaid/techaid-dashboard/compare/v1.0.28...v1.1.0) (2026-07-07)


### Features

* add notes section to referee details ([#65](https://github.com/CommunityTechaid/techaid-dashboard/issues/65)) ([2e4c175](https://github.com/CommunityTechaid/techaid-dashboard/commit/2e4c175daa2b561ef904dca94ed77a8e2c6e328d))
* exclude statuses in device filter ([#64](https://github.com/CommunityTechaid/techaid-dashboard/issues/64)) ([4b550e8](https://github.com/CommunityTechaid/techaid-dashboard/commit/4b550e88eadd96124c70bb33e31e772b89f18062))


### Bug Fixes

* add CSP and security headers (digital-hygiene batch 2) ([#90](https://github.com/CommunityTechaid/techaid-dashboard/issues/90)) ([995fc92](https://github.com/CommunityTechaid/techaid-dashboard/commit/995fc92c4ed3a6438991cdc2edcc43e35a79c698))
* allow operators to clear a collection/delivery booking on device requests ([#42](https://github.com/CommunityTechaid/techaid-dashboard/issues/42)) ([1a6e753](https://github.com/CommunityTechaid/techaid-dashboard/commit/1a6e75396ccbff031100c2e8f591a90c9e2b4667))
* Assign Roles modal typeahead was broken — duplicate $term variable (hygiene 5.6 spec) ([#107](https://github.com/CommunityTechaid/techaid-dashboard/issues/107)) ([d69743f](https://github.com/CommunityTechaid/techaid-dashboard/commit/d69743f2f1fcaed0ed63a41e801173814619f5b2))
* convert formly string expressions to CSP-safe functions ([#92](https://github.com/CommunityTechaid/techaid-dashboard/issues/92)) ([73ba160](https://github.com/CommunityTechaid/techaid-dashboard/commit/73ba16067d1c642e9516b9b66c015e075594153f))
* keep submit buttons clickable and explain invalid forms via toast (hygiene 3.2) ([#97](https://github.com/CommunityTechaid/techaid-dashboard/issues/97)) ([26620c4](https://github.com/CommunityTechaid/techaid-dashboard/commit/26620c4f48f445a8af8aaa91075f515183de4d71))
* move clear-date button inline with field and auto-save on click ([#42](https://github.com/CommunityTechaid/techaid-dashboard/issues/42)) ([fe3629f](https://github.com/CommunityTechaid/techaid-dashboard/commit/fe3629ff5d01badba21ed8862562a7b6e3947dc2))
* redirect to login on expired session instead of Access Denied popup ([#78](https://github.com/CommunityTechaid/techaid-dashboard/issues/78)) ([6464f7d](https://github.com/CommunityTechaid/techaid-dashboard/commit/6464f7d71baf433469cd4739b97a9505ea6f6a31))
* refresh Devices-tab count after assigning devices (hygiene 5.3 lifecycle spec) ([#105](https://github.com/CommunityTechaid/techaid-dashboard/issues/105)) ([a70b0ef](https://github.com/CommunityTechaid/techaid-dashboard/commit/a70b0ef56d0bba8623e7190f328b49b347da3d16))
* resolve UAT CSP soak findings (digital-hygiene batch 2 follow-up) ([#91](https://github.com/CommunityTechaid/techaid-dashboard/issues/91)) ([6eeb866](https://github.com/CommunityTechaid/techaid-dashboard/commit/6eeb866eb45ae015e68972bb1a54f87b5074f85c))
* security & dependency patch (digital-hygiene batch 1) ([#89](https://github.com/CommunityTechaid/techaid-dashboard/issues/89)) ([d61c68e](https://github.com/CommunityTechaid/techaid-dashboard/commit/d61c68e20ee456911fc6b42b89308158a63a7250))
* show System for automated audit revisions ([#56](https://github.com/CommunityTechaid/techaid-dashboard/issues/56)) ([cf99dd8](https://github.com/CommunityTechaid/techaid-dashboard/commit/cf99dd8c9944362bd4f29c3eb20b253f2ca367e8))
* stop formly scrubbing conditional device fields on type toggle (hygiene 3.1) ([#96](https://github.com/CommunityTechaid/techaid-dashboard/issues/96)) ([e2f9fce](https://github.com/CommunityTechaid/techaid-dashboard/commit/e2f9fcee14fc0fbc53e6ddbae8d86327ec1d2db6))
* surface lookup failures, config-drive PDF URL, unify dates and delete confirms (hygiene 3.4) ([#98](https://github.com/CommunityTechaid/techaid-dashboard/issues/98)) ([5a2b203](https://github.com/CommunityTechaid/techaid-dashboard/commit/5a2b20350e976a7580dc8e9211b0da7f53385c7c))


### Performance Improvements

* bundle budgets + minified UAT builds (hygiene 6.1) ([#110](https://github.com/CommunityTechaid/techaid-dashboard/issues/110)) ([23406af](https://github.com/CommunityTechaid/techaid-dashboard/commit/23406af4dda6e31c3534ed0dc3389de05b4fbc45))
* OnPush change-detection pilot on donor-index (hygiene 6.5) ([#111](https://github.com/CommunityTechaid/techaid-dashboard/issues/111)) ([d24f864](https://github.com/CommunityTechaid/techaid-dashboard/commit/d24f864e14d425524d0c69b43df029b4e7d1e225))
* route-level code splitting via loadComponent (hygiene 6.2) ([#109](https://github.com/CommunityTechaid/techaid-dashboard/issues/109)) ([016b941](https://github.com/CommunityTechaid/techaid-dashboard/commit/016b941732056b3d09a46406d222a5d004aa70ab))

## [1.0.28](https://github.com/CommunityTechaid/techaid-dashboard/compare/v1.0.27...v1.0.28) (2026-06-01)


### Bug Fixes

* clone Apollo response nested objects in device-request-info ([#71](https://github.com/CommunityTechaid/techaid-dashboard/issues/71)) ([8ca276b](https://github.com/CommunityTechaid/techaid-dashboard/commit/8ca276b1fafe3cfe47c7b605481e7c5c5021906f))
* guard user/role detail tabs against null nested relationships ([#75](https://github.com/CommunityTechaid/techaid-dashboard/issues/75)) ([2f6a0d7](https://github.com/CommunityTechaid/techaid-dashboard/commit/2f6a0d7350660063707be521ef42641400c7ba17))
* replace Apollo v4 response mutations in reports and user-permissions ([#39](https://github.com/CommunityTechaid/techaid-dashboard/issues/39)) ([#69](https://github.com/CommunityTechaid/techaid-dashboard/issues/69)) ([89a441e](https://github.com/CommunityTechaid/techaid-dashboard/commit/89a441e8c013466a4f3c423317ce5c2d71fadc3a))
* send pagination sort direction as String in user tables ([#72](https://github.com/CommunityTechaid/techaid-dashboard/issues/72)) ([#73](https://github.com/CommunityTechaid/techaid-dashboard/issues/73)) ([aa22a14](https://github.com/CommunityTechaid/techaid-dashboard/commit/aa22a14118b54d9f89ba150cc4890e22819da3c2))
* truncate long GraphQL error toasts in device-request-info ([#38](https://github.com/CommunityTechaid/techaid-dashboard/issues/38)) ([#66](https://github.com/CommunityTechaid/techaid-dashboard/issues/66)) ([9e6085c](https://github.com/CommunityTechaid/techaid-dashboard/commit/9e6085c5fccdbf6f3336302abbf967330adf3eb8))

## [Unreleased]

### Added
- Issue Triage Workflow documented in `CLAUDE.md` for automated bug-issue handling
- E2E regression test `DEVREQ-B1` for device-type toggle Formly flush
- E2E regression tests for the May bug batch
- Week-button calendar on D&D now shows current week + 3 upcoming

### Changed
- Sweep edit forms to use the same required-field feedback pattern as kit-info
- Production SWA deploy is now triggered manually and built from `dev`
- Loading bar and spinner recoloured from amber to sidebar blue
- Age column hidden from device tables
- Inline-critical CSS optimisation disabled in production build
- D&D week filter now shows all statuses

### Fixed
- kit-info surfaces required-field feedback when Save clicked on an invalid form
- Public device-request form: silent submit failure when 3-request limit hit; error toast cleanup
- Numeric inline-edit values coerced to `Int` before save
- kit-info: untick stays disabled and Save sends `type=null` (#48)
- kit-status radio buttons: missing left padding (#45)
- `subStatus` flags no longer scrubbed on hide-state transitions
- Startup interstitial delayed by 1s grace window to avoid flicker
- kit form render deferred until kit data has loaded; patched after load so stored flags survive Formly's stale controls
- Nested kit fields deep-copied so Formly can write defaults
- Show/hide toggle preserves `id` through safeHtml sanitisation
- Three latent `hideExpression` bugs found in the sweep
- `hideExpression` toggles that never flushed
- Find Email: not-found prompt now appears for unknown emails
- Four bugs fixed in the public device-request form
- Swapped totals in the device-request filter info label
- Devices/requests not loading inside related records
- UAT website bug XMAB-B (#46)

[Unreleased]: https://github.com/CommunityTechaid/techaid-dashboard/compare/master...dev
