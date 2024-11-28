import {GetObjectCommand, paginateListObjectsV2, S3Client} from '@aws-sdk/client-s3';
import * as core from '@actions/core';
import {getInputs, S3Inputs, setOutputs} from './io-helper';
import * as fs from 'fs';
import {Readable} from 'stream';
import path from 'path';
import {StreamingBlobPayloadOutputTypes} from '@smithy/types';

function checkKey(key?: string, prefix?: string): boolean {
  if (key != null) {
    if (prefix == null || prefix.length === 0)
      return true;
    if (prefix.endsWith('/'))
      return true;
    if (prefix === key)
      return true;
    if (key.startsWith(prefix + '/'))
      return true;
  }
  return false;
}

function createFolder(file: string) {
  const paths = file.split('/');
  const p: string[] = [];
  for (let i = 0, len = paths.length - 1; i < len; i++) {
    p.push(paths[i]);
    const v = p.join('/');
    if (v.length > 0 && !fs.existsSync(v)) {
      core.debug(`Creating directory ${v}`);
      fs.mkdirSync(v);
    }
  }
}

function saveFile(file: string, body?: StreamingBlobPayloadOutputTypes): boolean {
  core.debug(`Downloading file ${file}`);
  createFolder(file);
  if (typeof body === 'string' || body instanceof Uint8Array || body instanceof Buffer) {
    fs.writeFileSync(file, body);
    core.info(`Downloaded file ${file}`);
    return true;
  } else if (body instanceof Blob) {
    fs.createWriteStream(file).write(body);
    core.info(`Downloaded file ${file}`);
    return true;
  } else if (body instanceof Readable) {
    fs.createWriteStream(file).write(body);
    core.info(`Downloaded file ${file}`);
    return true;
  } else {
    return false;
  }
}

(async function run() {
  try {
    const inputs: S3Inputs = getInputs();

    const s3 = new S3Client({
      credentials: {
        accessKeyId: inputs.awsAccessKeyId,
        secretAccessKey: inputs.awsSecretAccessKey,
      },
      region: inputs.awsRegion,
    });

    const outputs: any = {
      succeeded: 0,
      failed: 0
    };
    const paginator = paginateListObjectsV2(
      {
        client: s3,
        pageSize: 500
      },
      {
        Bucket: inputs.awsBucket,
        Prefix: inputs.target
      },
    );

    for await (const page of paginator) {
      const contents = page.Contents ?? [];

      for (const content of contents) {
        if (checkKey(content?.Key, inputs.source)) {
          if (content.Key!.endsWith('/')) {
            core.warning(`Can't download file "${content.Key}"`);
            outputs.failed++;
          } else {
            const object = await s3.send(
              new GetObjectCommand({
                Bucket: inputs.awsBucket,
                Key: content.Key!
              }),
            );

            const file = path.join(
              inputs.target.endsWith('/') ? inputs.target : inputs.target + '/',
              content.Key!.substring(inputs.source.length));

            const saved = saveFile(file, object.Body);
            if (saved) {
              outputs.succeeded++;
            } else {
              outputs.failed++;
            }
          }
        }
      }
    }

    core.info(`Downloaded files from ${inputs.source} to ${inputs.target}.`);
    setOutputs(outputs);
  } catch (err: any) {
    core.setFailed(err.message);
  }
})();
