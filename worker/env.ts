import type { Directory } from "./directory.ts";
import type { Space } from "./space.ts";

export type Env = {
  DIRECTORY: DurableObjectNamespace<Directory>;
  SPACES: DurableObjectNamespace<Space>;
  SIGNUP_CODE: string;
};
