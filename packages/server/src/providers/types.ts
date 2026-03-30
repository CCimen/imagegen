import type { ProviderName } from "@imagegen/contracts";

import type { ProviderEditRequest, ProviderGenerateRequest, ProviderResult } from "../domain/types.js";

export interface ImageProvider {
  readonly name: ProviderName;
  generate(request: ProviderGenerateRequest): Promise<ProviderResult>;
  edit(request: ProviderEditRequest): Promise<ProviderResult>;
}
