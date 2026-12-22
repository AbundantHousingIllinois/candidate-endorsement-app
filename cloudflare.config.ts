import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig(({ mode }) => ({
	worker: {
		// Change both names before your first deploy if you run more than one copy.
		name: "endorsement-committee",
		compatibilityDate: "2026-12-08",
		entrypoint,
		observability: { enabled: true },
		env: {
			DB: bindings.d1({ name: "endorsement-committee" }),
			// Locally, EDITORS comes from .dev.vars. Online, set it with the command in the README.
			...(mode === "development" ? { EDITORS: bindings.secret() } : {}),
		},
		// Simulated Cloudflare Access sign-in for `cf dev` only.
		...(mode === "development"
			? { access: { dev: { aud: "local", identity: { email: "local-dev@example.com" } } } }
			: {}),
	},
}));
