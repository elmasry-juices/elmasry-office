// Netlify function wrapper: the same request handler the server uses, with no
// listening socket. One cold start runs the DB schema + owner bootstrap once.
process.env.OFFICE_SERVERLESS = '1';

const serverless = require('serverless-http');
const { requestListener, boot } = require('../../server');

const wrapped = serverless(requestListener);
let booting = null;

exports.handler = async (event, context) => {
  if (!booting) booting = boot();
  await booting;
  context.callbackWaitsForEmptyEventLoop = false;
  return wrapped(event, context);
};
