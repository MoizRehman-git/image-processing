const LAMBDA_URL = 'https://2nzmtfdvxp33ifa75pcp547s7q0azcej.lambda-url.us-east-1.on.aws/';
const S3_BUCKET = 'my-image-processor-bucket';
const AWS_REGION = 'us-east-1';

let selectedFilter = 'grayscale';
let uploadedFile = null;

// ── Upload zone click ──────────────────────────────────────────────────────
document.getElementById('dropzone').onclick = () =>
  document.getElementById('fileInput').click();

// ── File selected ──────────────────────────────────────────────────────────
document.getElementById('fileInput').onchange = (e) => {
  uploadedFile = e.target.files[0];
  if (!uploadedFile) return;
  const reader = new FileReader();
  reader.onload = ev => {
    const img = document.getElementById('preview');
    img.src = ev.target.result;
    img.hidden = false;
  };
  reader.readAsDataURL(uploadedFile);
  document.getElementById('processBtn').disabled = false;
};

// ── Filter buttons ─────────────────────────────────────────────────────────
document.querySelectorAll('.filter').forEach(btn => {
  btn.onclick = () => {
    document.querySelectorAll('.filter').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    selectedFilter = btn.dataset.filter;
  };
});

// ── Process button ─────────────────────────────────────────────────────────
document.getElementById('processBtn').onclick = async () => {
  if (!uploadedFile) return;

  document.getElementById('processBtn').disabled = true;
  document.getElementById('result').hidden = true;

  const jobId = 'job-' + Date.now();
  const inputKey = 'uploads/' + jobId + '-' + uploadedFile.name.replace(/\s+/g, '-');

  try {
    // ── Step 1: Convert image to base64 and send to Lambda ────────────────
    showStatus('Reading image...', 10);

    const base64 = await toBase64(uploadedFile);

    // ── Step 2: Send everything to Lambda in one POST ─────────────────────
    showStatus('Sending to Lambda...', 30);

    const postRes = await fetch(LAMBDA_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jobId,
        inputKey,
        filter: selectedFilter,
        imageData: base64,
        contentType: uploadedFile.type
      })
    });

    if (!postRes.ok) {
      const err = await postRes.text();
      throw new Error('Lambda POST failed: ' + err);
    }

    showStatus('Processing image...', 55);

    // ── Step 3: Poll Lambda for job status ────────────────────────────────
    let done = false;
    let attempts = 0;

    while (!done && attempts < 30) {
      await wait(2000);

      const pollRes = await fetch(LAMBDA_URL + '?jobId=' + jobId, {
        method: 'GET',
        headers: { 'Content-Type': 'application/json' }
      });

      if (!pollRes.ok) {
        attempts++;
        continue;
      }

      const data = await pollRes.json();
      console.log('Poll result:', data);

      if (data.status === 'DONE' && data.outputKey) {
        showStatus('Done! ✅', 100);
        showResult(uploadedFile, data.outputKey);
        done = true;
      } else if (data.status === 'FAILED') {
        showStatus('❌ Processing failed. Check CloudWatch logs.', 0);
        done = true;
      } else {
        const pct = 55 + Math.min(attempts * 3, 35);
        showStatus('Processing... (' + (data.status || 'waiting') + ')', pct);
      }

      attempts++;
    }

    if (!done) {
      showStatus('⏱ Timed out — check CloudWatch logs for errors.', 0);
    }

  } catch (err) {
    console.error('Error:', err);
    showStatus('❌ Error: ' + err.message, 0);
  } finally {
    document.getElementById('processBtn').disabled = false;
  }
};

// ── Helpers ────────────────────────────────────────────────────────────────
function toBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(',')[1]);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function wait(ms) {
  return new Promise(r => setTimeout(r, ms));
}

function showStatus(text, progress) {
  document.getElementById('status').hidden = false;
  document.getElementById('statusText').textContent = text;
  document.getElementById('bar').style.width = progress + '%';
}

function showResult(originalFile, outputKey) {
  // Show original
  const reader = new FileReader();
  reader.onload = e => {
    document.getElementById('originalOut').src = e.target.result;
  };
  reader.readAsDataURL(originalFile);

  // Show processed — via Lambda GET so S3 doesn't need to be public
  const processedUrl = LAMBDA_URL + '?outputKey=' + encodeURIComponent(outputKey);
  document.getElementById('processedOut').src = processedUrl;

  document.getElementById('filterLabel').textContent =
    selectedFilter.charAt(0).toUpperCase() + selectedFilter.slice(1);

  document.getElementById('downloadLink').href = processedUrl;
  document.getElementById('result').hidden = false;
}