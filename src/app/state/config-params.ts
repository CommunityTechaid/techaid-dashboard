export interface ConfigParams {
    production: boolean;
    graphql_endpoint: string;
    environment: string;
    auth_enabled: boolean;
    remote_config: boolean;
    auth_endpoint?: string;
    auth_audience: string;
    /** Auth0 SPA client: Production in prod builds, Dev & UAT everywhere else. */
    auth_client_id: string;
    version: any;
    pusher?: any;
    pdf_generator_url: string;
    turnstile_site_key?: string;
    /** Prototype flag: gates the scan-driven device prep-mode UI + route (off in prod). */
    feature_prep_mode?: boolean;
    /**
     * Treat the `dev:tech` permission as near-full access when deciding which screens to show
     * (see shared/services/dev-tech-wildcard.ts). Never true in production.
     */
    dev_tech_wildcard?: boolean;
    /** The standalone public request app (techaid-dashboard-public). public-pages-moved sends visitors there. */
    public_app_url?: string;
}
