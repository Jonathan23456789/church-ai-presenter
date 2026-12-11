async function check() {
  const res = await fetch('https://huggingface.co/api/models/Xenova/whisper-tiny');
  const data = await res.json();
  console.log('Siblings:', data.siblings?.map((s: any) => s.rfilename));
}
check().catch(console.error);
