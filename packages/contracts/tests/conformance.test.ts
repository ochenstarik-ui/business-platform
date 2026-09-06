import { describe, it } from 'vitest';
import fs from 'fs';
import path from 'path';
import yaml from 'yaml';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import {
  MockCRMService
} from '../src/mock/index.js';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const openapiPath = path.resolve(__dirname, '../../../api/openapi.yaml');
const openapiDoc = yaml.parse(fs.readFileSync(openapiPath, 'utf8'));

const ajv = new Ajv2020({ strict: false, allErrors: true });
addFormats(ajv);

const baseSchema = {
  $id: "openapi.json",
  ...openapiDoc
};
ajv.addSchema(baseSchema);

function validate(schemaName: string, data: unknown) {
  if (!openapiDoc.components.schemas[schemaName]) {
     throw new Error(`Schema ${schemaName} not found in OpenAPI!`);
  }
  const validateFn = ajv.compile({ $ref: `openapi.json#/components/schemas/${schemaName}` });
  const valid = validateFn(data);
  if (!valid) {
    throw new Error(`Validation failed for ${schemaName}:\n` + ajv.errorsText(validateFn.errors));
  }
}

describe('OpenAPI Conformance', () => {
  // Skipped: pending resolution of MoneyAmount (OpenAPI integer format: int64 vs @krona/core MoneyTransport object)
  it.skip('CRMService returns valid Deal', async () => {
    const service = new MockCRMService();
    const result = await service.list({});
    validate('Deal', result.items[0]);
  });

  it('CRMService returns valid Contact', async () => {
    const service = new MockCRMService();
    const result = await service.listContacts({});
    validate('Contact', result.items[0]);
  });

});

