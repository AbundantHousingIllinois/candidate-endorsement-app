import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
	worker: {
		// Change both names before your first deploy if you run more than one copy.
		name: "endorsement-committee",
		compatibilityDate: "2026-12-08",
		entrypoint,
		// Errors are logged. Visits aren't, because those logs include IP addresses.
		observability: {
			enabled: true,
			logs: { enabled: true, invocationLogs: false },
			traces: { enabled: false },
		},
		env: {
			DB: bindings.d1({ name: "endorsement-committee" }),
			LOGIN_LIMIT: bindings.rateLimit({ namespace: "1001", simple: { limit: 10, period: 60 } }),
		},
	},
});
