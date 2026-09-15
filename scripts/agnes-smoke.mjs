import {
  createAgnesVideo,
  diagnoseAgnesConnection,
  generateAgnesImage,
  getAgnesConfig,
  waitForAgnesVideo,
} from '../src/media/providers/agnes.js';

const args = new Set(process.argv.slice(2));
const resumeVideoArg = [...args].find(arg => arg.startsWith('--resume-video='));
const resumeVideoId = resumeVideoArg ? resumeVideoArg.slice('--resume-video='.length) : '';
const runAll = args.has('--all');
const runImage = runAll || args.has('--image');
const runVideo = runAll || args.has('--video');
const runRealGeneration = runImage || runVideo;
const confirmed = args.has('--confirm-real-generation');

function print(label, value) {
  console.log(`${label}: ${JSON.stringify(value, null, 2)}`);
}

const diagnosis = await diagnoseAgnesConnection();
print('Diagnóstico Agnes', diagnosis);

if (!diagnosis.ok) {
  process.exitCode = 1;
} else if (resumeVideoId) {
  const video = await waitForAgnesVideo(resumeVideoId);
  print('Tarefa de vídeo retomada', {
    success: video.success,
    provider: video.provider,
    model: video.model,
    status: video.status,
    seconds: video.seconds,
    size: video.size,
    videoUrl: video.videoUrl,
  });
  if (!video.success || video.status !== 'completed' || !video.videoUrl) process.exitCode = 4;
} else if (runRealGeneration) {
  const config = getAgnesConfig();
  if (!config.enabled) {
    console.error('A Agnes foi validada, mas AGNES_ENABLED ainda está false.');
    process.exitCode = 2;
  } else if (!config.smokeTestsEnabled || !confirmed) {
    console.error('Geração real bloqueada. Use AGNES_SMOKE_TESTS_ENABLED=true e --confirm-real-generation.');
    process.exitCode = 3;
  } else {
    if (runImage) {
      const image = await generateAgnesImage({
        prompt: 'Uma esfera luminosa violeta representando o Samuel AI, fundo escuro elegante, composição limpa, sem texto',
        size: '1K',
        ratio: '1:1',
      });
      print('Smoke test de imagem', {
        success: image.success,
        provider: image.provider,
        model: image.model,
        imageUrl: image.imageUrl,
      });
    }

    if (runVideo) {
      const created = await createAgnesVideo({
        prompt: 'Uma esfera luminosa violeta flutua suavemente em um ambiente escuro elegante, câmera se aproxima devagar, movimento cinematográfico',
        width: 1152,
        height: 768,
        numFrames: 81,
        frameRate: 24,
      });
      print('Tarefa de vídeo criada', {
        success: created.success,
        videoId: created.videoId,
        model: created.model,
        status: created.status,
      });
      const video = await waitForAgnesVideo(created.videoId);
      print('Smoke test de vídeo', {
        success: video.success,
        provider: video.provider,
        model: video.model,
        status: video.status,
        seconds: video.seconds,
        size: video.size,
        videoUrl: video.videoUrl,
      });
      if (!video.success || video.status !== 'completed' || !video.videoUrl) process.exitCode = 4;
    }
  }
}
