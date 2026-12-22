declare module "*.html?raw" {
	const content: string;
	export default content;
}

interface ImportMeta {
	glob(pattern: string, options: { eager: true; import: "default" }): Record<string, unknown>;
}

declare module "*.csv?raw" {
	const text: string;
	export default text;
}
