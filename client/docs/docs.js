/* The API docs page at /docs/: Swagger UI reading /openapi.json, with our own field tables for the schemas. */
import SwaggerUI from 'swagger-ui-dist/swagger-ui-es-bundle.js';
import 'swagger-ui-dist/swagger-ui.css';
import './docs.css';
import { cleanSchemas } from './schemas.js';

fetch('/openapi.json')
  .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`status ${res.status}`))))
  .then((spec) => SwaggerUI({
    spec,
    dom_id: '#docs',
    deepLinking: true,
    displayRequestDuration: true,
    tryItOutEnabled: true,
    validatorUrl: null,
    syntaxHighlight: { theme: 'nord' },
    plugins: [cleanSchemas(spec)],
  }))
  .catch((err) => { document.getElementById('docs').textContent = `The API description could not be loaded (${err.message}). Reload the page to try again.`; });
