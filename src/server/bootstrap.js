import express from 'express';
import {createServer} from 'node:http';
import {Server} from 'socket.io';
import {close as closeDatabase} from './db/pool.js';
import {close as closeControlDatabase} from './db/control-pool.js';
import {installRealtime} from './realtime/index.js';
import {registerHttp} from './http/app.js';
import {startPush} from './modules/push/index.js';
import {registerPublicAssets} from './http/public-assets.js';

const app = express();
app.disable('x-powered-by');
app.set('trust proxy',1);
const http = createServer(app);
const io = new Server(http, {maxHttpBufferSize: 100_000});
const stopPush=startPush();
const closeDatabases=async()=>{await Promise.all([closeDatabase(),closeControlDatabase()]);};
const {shutdown}=installRealtime(io,closeDatabases);
function stop() {stopPush();shutdown();}
registerHttp(app,io,express);
registerPublicAssets(app,express);

const port = Number(process.env.PORT) || 3000;
http.listen(port, '0.0.0.0', () => console.log('REMEDIUM CINEMA COSMOS listening on ' + port));
process.once('SIGTERM', stop);
process.once('SIGINT', stop);
