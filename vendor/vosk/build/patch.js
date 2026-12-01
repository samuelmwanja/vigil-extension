// Make vosk-browser 0.0.8 run under a Manifest V3 extension CSP:
//  1. load the worker from a packaged file instead of a blob: URL
//  2. replace embind's `new Function` named-wrapper with a plain closure
const fs = require('fs');
const [srcMain, srcWorker, outDir] = process.argv.slice(2);

let main = fs.readFileSync(srcMain, 'utf8');
const re = /var WorkerFactory = createBase64WorkerFactory\('[A-Za-z0-9+/=]+'[^;]*\);/;
if (!re.test(main)) throw new Error('WorkerFactory line not found');
main = main.replace(re,
  "// [Vigil patch] MV3 forbids blob: workers; load the packaged worker file instead.\n" +
  "    var VOSK_WORKER_URL = (typeof document !== 'undefined' && document.currentScript && document.currentScript.src)\n" +
  "        ? new URL('vosk-worker.js', document.currentScript.src).href : 'vosk-worker.js';\n" +
  "    var WorkerFactory = function WorkerFactory(options) { return new Worker(VOSK_WORKER_URL, options); };");
fs.writeFileSync(outDir + '/vosk.js', '/* vosk-browser 0.0.8 (Apache-2.0), patched for Manifest V3 by Vigil */\n' + main);

let worker = fs.readFileSync(srcWorker, 'latin1');
const startTok = 'function createNamedFunction(name,body){';
const a = worker.indexOf(startTok);
if (a < 0) throw new Error('createNamedFunction not found');
const endTok = '(body)}';
const b = worker.indexOf(endTok, a);
if (b < 0 || b - a > 400) throw new Error('createNamedFunction end not found');
const original = worker.slice(a, b + endTok.length);
if (!original.includes('new Function')) throw new Error('unexpected createNamedFunction body');
worker = worker.slice(0, a) +
  'function createNamedFunction(name,body){/* [Vigil patch] plain closure: MV3 CSP forbids runtime code generation */return function(){"use strict";return body.apply(this,arguments)}}' +
  worker.slice(b + endTok.length);

// Replace a whole function (from its declaration to a unique end token) with new source.
function replaceFunction(src, startTok, endTok, replacement) {
  const a = src.indexOf(startTok);
  if (a < 0) throw new Error('not found: ' + startTok);
  const b = src.indexOf(endTok, a);
  if (b < 0) throw new Error('end not found: ' + startTok);
  return src.slice(0, a) + replacement + src.slice(b + endTok.length);
}

// embind craftInvokerFunction: same behaviour as the string-built version, as a closure
// (mirrors Emscripten's DYNAMIC_EXECUTION=0 implementation).
worker = replaceFunction(worker, 'function craftInvokerFunction(', 'return invokerFunction}',
'function craftInvokerFunction(humanName,argTypes,classType,cppInvokerFunc,cppTargetFunc){' +
'/* [Vigil patch] closure instead of generated code */' +
'var argCount=argTypes.length;if(argCount<2){throwBindingError("argTypes array size mismatch! Must at least get return value and \'this\' types!")}' +
'var isClassMethodFunc=argTypes[1]!==null&&classType!==null;var needsDestructorStack=false;' +
'for(var i=1;i<argTypes.length;++i){if(argTypes[i]!==null&&argTypes[i].destructorFunction===undefined){needsDestructorStack=true;break}}' +
'var returns=argTypes[0].name!=="void";var expectedArgCount=argCount-2;' +
'return function(){' +
'if(arguments.length!==expectedArgCount){throwBindingError("function "+humanName+" called with "+arguments.length+" arguments, expected "+expectedArgCount+" args!")}' +
'var destructors=needsDestructorStack?[]:null;var invokerArgs=[cppTargetFunc];var thisWired;' +
'if(isClassMethodFunc){thisWired=argTypes[1].toWireType(destructors,this);invokerArgs.push(thisWired)}' +
'var wired=new Array(expectedArgCount);' +
'for(var i=0;i<expectedArgCount;++i){wired[i]=argTypes[i+2].toWireType(destructors,arguments[i]);invokerArgs.push(wired[i])}' +
'var rv=cppInvokerFunc.apply(null,invokerArgs);' +
'if(needsDestructorStack){runDestructors(destructors)}else{for(var i=isClassMethodFunc?1:2;i<argTypes.length;++i){var param=i===1?thisWired:wired[i-2];if(argTypes[i].destructorFunction!==null){argTypes[i].destructorFunction(param)}}}' +
'if(returns){return argTypes[0].fromWireType(rv)}' +
'}}');

// embind __emval_get_method_caller: closure version.
worker = replaceFunction(worker, 'function __emval_get_method_caller(', 'return __emval_addMethodCaller(invokerFunction)}',
'function __emval_get_method_caller(argCount,argTypes){' +
'/* [Vigil patch] closure instead of generated code */' +
'var types=__emval_lookupTypes(argCount,argTypes);var retType=types[0];var offsets=[];var offset=0;' +
'for(var i=0;i<argCount-1;++i){offsets.push(offset);offset+=types[i+1]["argPackAdvance"]}' +
'var invokerFunction=function(handle,name,destructors,args){var a=new Array(argCount-1);' +
'for(var i=0;i<argCount-1;++i){a[i]=types[i+1].readValueFromPointer(args+offsets[i])}' +
'var rv=handle[name].apply(handle,a);' +
'for(var i=0;i<argCount-1;++i){if(types[i+1]["deleteObject"]){types[i+1].deleteObject(a[i])}}' +
'if(!retType.isVoid){return retType.toWireType(destructors,rv)}};' +
'return __emval_addMethodCaller(invokerFunction)}');

if (/new_\(Function/.test(worker)) throw new Error('new_(Function still present');

if (/new Function/.test(worker)) throw new Error('new Function still present');
fs.writeFileSync(outDir + '/vosk-worker.js', '/* vosk-browser 0.0.8 worker (Apache-2.0), patched for Manifest V3 by Vigil */\n' + worker, 'latin1');
console.log('ok', fs.statSync(outDir + '/vosk.js').size, fs.statSync(outDir + '/vosk-worker.js').size);
