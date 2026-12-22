import { env } from "cloudflare:workers";
import { getContent, setContent } from "./store.ts";

// Who's asking, and what they can do:
//   editor     sets up the site and records decisions
//   committee  reads everything, including votes and notes
//   member     reads candidates' answers only
//   public     the same as a member, without a password, once an editor turns that on
//
// Each role has one shared password. The app makes the passwords itself, so nobody reuses
// one from somewhere else. Only a salted hash is stored.
export type Role = "editor" | "committee" | "member" | "public";
export const ROLES = ["editor", "committee", "member"] as const;
export type PasswordRole = (typeof ROLES)[number];
export interface Viewer {
	role: Role;
	name: string;
	/** True when Cloudflare Access did the sign-in. */
	access?: boolean;
}
export interface AuthSettings {
	secret: string;
	hashes: Partial<Record<PasswordRole, string>>;
	public: boolean;
}

const DAYS = 30;
const enc = new TextEncoder();
const hex = (b: ArrayBuffer | Uint8Array) =>
	Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");
const random = (n: number) => hex(crypto.getRandomValues(new Uint8Array(n)));
// Capitals, spaces and hyphens don't count, so the passwords are easy to type.
const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const cookieName = (url: URL) => (url.protocol === "https:" ? "__Host-session" : "session-local");

async function hmac(secret: string, text: string): Promise<string> {
	const key = await crypto.subtle.importKey(
		"raw",
		enc.encode(secret),
		{ name: "HMAC", hash: "SHA-256" },
		false,
		["sign"],
	);
	return hex(await crypto.subtle.sign("HMAC", key, enc.encode(text)));
}
const same = (a: string, b: string) =>
	a.length === b.length && crypto.subtle.timingSafeEqual(enc.encode(a), enc.encode(b));

export const newAuth = (): AuthSettings => ({ secret: random(32), hashes: {}, public: false });

function randomIndex(n: number): number {
	const limit = Math.floor(0x100000000 / n) * n;
	for (;;) {
		const [x] = crypto.getRandomValues(new Uint32Array(1));
		if (x < limit) return x % n;
	}
}
export function newPassword(): string {
	const picked = new Set<string>();
	while (picked.size < 4) picked.add(WORDS[randomIndex(WORDS.length)]);
	return [...picked].join("-");
}
export async function setPassword(auth: AuthSettings, role: PasswordRole): Promise<string> {
	const password = newPassword(),
		salt = random(16);
	auth.hashes[role] = `${salt}.${await hmac(salt, plain(password))}`;
	return password;
}
export async function roleFor(auth: AuthSettings, typed: string): Promise<PasswordRole | null> {
	const p = plain(typed);
	let found: PasswordRole | null = null;
	for (const role of ROLES) {
		const [salt, hash] = auth.hashes[role]?.split(".") ?? [];
		if (hash && same(hash, await hmac(salt, p))) found ??= role;
	}
	return found;
}

// The cookie is signed with the role's current password hash, so a new password signs out
// everyone who used the old one.
const signature = (auth: AuthSettings, role: PasswordRole, body: string) =>
	hmac(auth.secret, `${body}.${auth.hashes[role]}`);
export async function sessionCookie(
	url: URL,
	auth: AuthSettings,
	role: PasswordRole,
	name: string,
): Promise<string> {
	const body = `${role}.${Date.now() + DAYS * 864e5}.${hex(enc.encode(name))}`;
	const secure = url.protocol === "https:" ? "; Secure" : "";
	return `${cookieName(url)}=${body}.${await signature(auth, role, body)}; Path=/; Max-Age=${DAYS * 86400}; HttpOnly; SameSite=Lax${secure}`;
}
export const clearCookie = (url: URL) =>
	`${cookieName(url)}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${url.protocol === "https:" ? "; Secure" : ""}`;

async function fromCookie(request: Request, auth: AuthSettings): Promise<Viewer | null> {
	const want = cookieName(new URL(request.url)) + "=";
	const value = request.headers
		.get("Cookie")
		?.split(/;\s*/)
		.find((c) => c.startsWith(want))
		?.slice(want.length);
	const m = value?.match(
		/^((editor|committee|member)\.(\d{13})\.((?:[0-9a-f]{2})*))\.([0-9a-f]{64})$/,
	);
	if (!m || Number(m[3]) < Date.now()) return null;
	const role = m[2] as PasswordRole;
	if (!auth.hashes[role] || !same(m[5], await signature(auth, role, m[1]))) return null;
	const name = new TextDecoder().decode(
		Uint8Array.from(m[4].match(/../g) ?? [], (h) => parseInt(h, 16)),
	);
	return { role, name };
}

// Optional: if Cloudflare Access protects this Worker, it decides who gets in and passwords
// aren't used. Emails in the EDITORS secret can edit. Everyone else reads as the committee.
async function fromAccess(ctx: ExecutionContext): Promise<Viewer | null> {
	const access = (
		ctx as ExecutionContext & {
			access?: { getIdentity(): Promise<{ email?: string } | undefined> };
		}
	).access;
	if (!access) return null;
	const email = (await access.getIdentity())?.email?.trim().toLowerCase();
	const editors = String((env as { EDITORS?: string }).EDITORS ?? "")
		.split(",")
		.map((e) => e.trim().toLowerCase());
	return {
		role: email && editors.includes(email) ? "editor" : "committee",
		name: email ?? "signed-in user",
		access: true,
	};
}

export async function viewer(
	request: Request,
	ctx: ExecutionContext,
	auth: AuthSettings | null,
): Promise<Viewer | null> {
	return (
		(await fromAccess(ctx)) ??
		(auth && (await fromCookie(request, auth))) ??
		(auth?.public ? { role: "public", name: "" } : null)
	);
}
export const loadAuth = () => getContent<AuthSettings>("auth");
export const saveAuth = (a: AuthSettings) => setContent("auth", a);

const WORDS = `acorn almond amber anchor antler apple apron arrow aspen autumn badge bagel bakery
balcony bamboo banjo barley basil basket beacon beaver bench berry birch biscuit
blanket blossom bonfire border bottle boulder bramble breeze bridge bronze brook
bucket butter button cabin cactus camera candle canoe canyon captain caramel carpet
carrot castle cedar cello cherry chestnut chimney cider cinnamon circle clover cobalt
coconut comet compass copper coral corner cotton cricket crystal cupcake curtain daisy
dancer denim desert dolphin donkey dragon drawer drummer eagle earth easel elbow ember
engine evening falcon farmer feather fiddle finch flannel flower forest fossil
fountain fox garden garlic gazebo ginger giraffe glacier goblet golden granite grape
gravel guitar hammer harbor harvest hazel helmet heron hickory honey horizon igloo
indigo island ivory jacket jasmine jigsaw jungle juniper kayak kernel kettle kitchen
kitten ladder lagoon lantern lava lavender lemon lentil library lilac linen lizard
lobster lumber magnet mango maple marble meadow melon mirror mitten monsoon morning
mosaic muffin mural mustard napkin nectar needle nickel noodle nutmeg oatmeal ocean
olive onion orbit orchard orchid otter oyster paddle palace panda paper parade parrot
pasta peach peanut pebble pelican pencil pepper piano pickle picnic pigeon pillow
pioneer planet plaza plum pocket pony poppy potato prairie pretzel puddle pumpkin
puppet puzzle quarry quilt rabbit radish raven ribbon river robin rocket rooster
saddle saffron sailor salmon sandal satin saturn scarf school shadow silver sparrow
spinach spruce squirrel staple sunset table tango teapot temple thimble ticket tiger
timber tomato trumpet tulip tunnel turnip turtle umbrella valley vanilla velvet violet
violin waffle wagon walnut walrus weaver willow window winter wizard yogurt zebra
zipper`.split(/\s+/);
