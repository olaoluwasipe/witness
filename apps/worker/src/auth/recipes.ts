/**
 * Login recipes (storageState default, cookie / magicUrl plugins).
 * Not used by the week-1 hello-run.
 */
export type LoginRecipe =
  | { kind: "storageState"; storageStateKey: string }
  | { kind: "cookie"; cookies: Array<{ name: string; value: string; domain: string }> }
  | { kind: "magicUrl"; url: string }
  | {
      kind: "credentials";
      loginUrl: string;
      username: string;
      password: string;
      successSelector?: string;
    };

export async function applyLoginRecipe(_recipe: LoginRecipe): Promise<void> {
  throw new Error("Target login recipes are not implemented in the hello-run stub.");
}
