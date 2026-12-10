import {registerHooks} from 'node:module';
import {appendFile} from 'node:fs/promises';

// This preload is used only by the isolated test server. No endpoint is contacted.
registerHooks({resolve(specifier,context,next){
  if(specifier==='web-push')return {url:import.meta.url,shortCircuit:true};
  return next(specifier,context);
}});

export async function sendNotification(subscription,payload,options){
  if(process.env.NODE_ENV!=='test'||!/^https:\/\/fcm\.googleapis\.com\/fcm\/send\/qa-[\w-]+$/.test(subscription.endpoint))
    throw new Error('Push QA receiver refused');
  await appendFile(process.env.REMEDIUM_TEST_PUSH_LOG,
    JSON.stringify({device:subscription.endpoint.split('/').at(-1),id:JSON.parse(payload).id,topic:options.topic})+'\n');
  if(subscription.endpoint.endsWith('-gone'))throw Object.assign(new Error('QA provider expired'),{statusCode:410});
  if(subscription.endpoint.endsWith('-retry'))throw Object.assign(new Error('QA provider busy'),{statusCode:429});
  return {statusCode:201};
}
