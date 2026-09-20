/**
 * Tool: longcat_video
 * Video generation with Meituan LongCat via Cog wrapper
 * GitHub: https://github.com/meituan/LongCat-Video
 * Wrapper: https://github.com/lucataco/cog-longcat
 */

import fetch from 'node-fetch';

export default {
  name: 'longcat_video',
  description: 'Generate videos using Meituan LongCat model. Supports text-to-video and image-to-video generation.',
  parameters: {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        description: 'Action to execute',
        enum: ['generate', 'generate_from_image', 'list_models', 'check_status'],
        required: true,
      },
      prompt: {
        type: 'string',
        description: 'Text prompt describing the video',
      },
      image_url: {
        type: 'string',
        description: 'Image URL for image-to-video generation',
      },
      duration: {
        type: 'number',
        description: 'Video duration in seconds',
        default: 4,
        minimum: 1,
        maximum: 8,
      },
      width: {
        type: 'number',
        description: 'Video width in pixels',
        default: 512,
      },
      height: {
        type: 'number',
        description: 'Video height in pixels',
        default: 512,
      },
      model: {
        type: 'string',
        description: 'LongCat model name',
        default: 'lucataco/longcat-7b',
      },
      api_key: {
        type: 'string',
        description: 'Cog API key',
      },
      provider: {
        type: 'string',
        description: 'Inference provider',
        enum: ['cog', 'replicate'],
        default: 'cog',
      },
      job_id: {
        type: 'string',
        description: 'Job ID to check status',
      },
    },
    required: ['action'],
  },

  async execute(params) {
    const { action, api_key: providedKey } = params;
    const apiKey = providedKey || process.env.COG_API_KEY || process.env.REPLICATE_API_TOKEN;
    const provider = params.provider || 'cog';

    try {
      switch (action) {
        case 'generate':
          return await generateVideo(params, apiKey, provider);
        case 'generate_from_image':
          return await generateFromImage(params, apiKey, provider);
        case 'list_models':
          return await listModels(apiKey, provider);
        case 'check_status':
          return await checkStatus(params.job_id, apiKey, provider);
        default:
          return { error: `Unknown action: ${action}` };
      }
    } catch (err) {
      return {
        error: `Failed to execute LongCat action: ${err.message}`,
        action,
        provider,
      };
    }
  },
};

async function generateVideo(params, apiKey, provider) {
  const { prompt, duration = 4, width = 512, height = 512, model = 'lucataco/longcat-7b', seed } = params;

  if (!prompt) {
    return {
      error: 'prompt is required for action: "generate"',
      examples: ['A cat walking in a sunny park', 'Sunset over the ocean', 'Futuristic city at night'],
    };
  }

  if (!apiKey) {
    return {
      error: `API key not configured for ${provider}`,
      instructions: `1. Get your API key from ${provider === 'cog' ? 'https://cog.ai/api-keys' : 'https://replicate.com/account'}
2. Add to .env: ${provider === 'cog' ? 'COG_API_KEY' : 'REPLICATE_API_TOKEN'}=your_key_here`,
    };
  }

  if (provider === 'cog') {
    const payload = { prompt, width, height, duration, seed };
    const headers = { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` };
    const response = await fetch(`https://api.cog.ai/v1/models/${model}/predictions`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const errorText = await response.text();
      return { error: `Cog API error: ${response.status}`, details: errorText };
    }

    const data = await response.json();
    if (data.id) {
      return {
        success: true,
        job_id: data.id,
        status: data.status || 'pending',
        message: 'Generation started. Use action: "check_status" to check progress.',
        urls: data.urls || [],
      };
    }
    return { success: true, video_url: data.video || data.url || data.output?.[0], output: data.output };
  }

  // Replicate implementation
  const payload = {
    input: { prompt, width, height, num_inference_steps: Math.floor(duration * 10), seed },
    version: 'latest',
  };
  const response = await fetch('https://api.replicate.com/v1/predictions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': `Token ${apiKey}` },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const errorText = await response.text();
    return { error: `Replicate API error: ${response.status}`, details: errorText };
  }

  const data = await response.json();
  return {
    success: true,
    job_id: data.id,
    status: data.status,
    urls: data.urls,
    message: 'Generation started on Replicate. Use action: "check_status" to check.',
  };
}

async function generateFromImage(params, apiKey, provider) {
  const { prompt, image_url, duration = 4, width = 512, height = 512, model = 'lucataco/longcat-7b', seed } = params;

  if (!prompt) return { error: 'prompt is required' };
  if (!image_url) return { error: 'image_url is required for image-to-video' };
  if (!apiKey) return { error: `API key not configured for ${provider}` };

  let imageData;
  try {
    const imgResponse = await fetch(image_url);
    imageData = await imgResponse.buffer();
  } catch (e) {
    return { error: `Failed to download image: ${e.message}` };
  }

  const base64Image = imageData.toString('base64');

  if (provider === 'cog') {
    const payload = { prompt, image: `data:image/png;base64,${base64Image}`, width, height, duration, fps: 24, seed };
    const headers = { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` };
    const response = await fetch(`https://api.cog.ai/v1/models/${model}/predictions`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const errorText = await response.text();
      return { error: `Cog API error: ${response.status}`, details: errorText };
    }

    const data = await response.json();
    if (data.id) {
      return { success: true, job_id: data.id, status: data.status || 'pending', message: 'Image-to-video generation started.' };
    }
    return { success: true, video_url: data.video || data.url, output: data.output };
  }

  // Replicate
  const payload = {
    input: { prompt, image: `data:image/png;base64,${base64Image}`, width, height, num_inference_steps: Math.floor(duration * 10), seed },
    version: 'latest',
  };
  const response = await fetch('https://api.replicate.com/v1/predictions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': `Token ${apiKey}` },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const errorText = await response.text();
    return { error: `Replicate API error: ${response.status}`, details: errorText };
  }

  const data = await response.json();
  return { success: true, job_id: data.id, status: data.status, urls: data.urls, message: 'Image-to-video generation started on Replicate.' };
}

async function listModels(apiKey, provider) {
  if (provider === 'cog' && apiKey) {
    const headers = { 'Authorization': `Bearer ${apiKey}` };
    const response = await fetch('https://api.cog.ai/v1/models', { method: 'GET', headers });
    if (response.ok) {
      const data = await response.json();
      return { success: true, models: data.models || data || [], count: data.models?.length || 0 };
    }
  }

  return {
    models: ['lucataco/longcat-7b', 'lucataco/longcat-14b', 'meituan/longcat-video-7b', 'meituan/longcat-video-14b'],
    message: 'Known LongCat models',
  };
}

async function checkStatus(jobId, apiKey, provider) {
  if (!jobId) return { error: 'job_id is required for action: "check_status"' };

  if (provider === 'cog' && apiKey) {
    const headers = { 'Authorization': `Bearer ${apiKey}` };
    const response = await fetch(`https://api.cog.ai/v1/predictions/${jobId}`, { method: 'GET', headers });
    if (response.ok) {
      const data = await response.json();
      return {
        success: true,
        job_id: jobId,
        status: data.status,
        progress: data.progress,
        video_url: data.video || data.url || data.output?.[0],
        output: data.output,
        completed: data.status === 'succeeded',
        failed: data.status === 'failed',
      };
    }
    return { error: 'Failed to check status', status: response.status };
  }

  // Replicate
  if (apiKey) {
    const response = await fetch(`https://api.replicate.com/v1/predictions/${jobId}`, {
      method: 'GET',
      headers: { 'Authorization': `Token ${apiKey}` },
    });
    if (response.ok) {
      const data = await response.json();
      return {
        success: true,
        job_id: jobId,
        status: data.status,
        output: data.output,
        logs: data.logs,
        error: data.error,
        completed: data.status === 'succeeded',
        failed: data.status === 'failed' || data.error,
      };
    }
    return { error: 'Failed to check status', status: response.status };
  }

  return { error: 'API key required for status check' };
}
