/* WebGLRenderer만 스텁한 three를 src/에 물려주는 로더 등록. */
import { register } from 'node:module';
import { pathToFileURL } from 'node:url';

register('./loader.mjs', pathToFileURL(new URL('.', import.meta.url).pathname));
