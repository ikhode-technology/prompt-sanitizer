export const SAMPLES = [
  {
    label: "Nginx 502 + DB creds",
    file: "nginx-error.log",
    text: `My nginx on 198.51.100.24 returns 502, upstream is the API at 192.0.2.17:8000.
DATABASE_URL=postgres://admin:S3cr3tP@ss!@db01.prod.internal:5432/app
2026/12/07 09:12:01 [error] connect() failed (111: Connection refused) while connecting to upstream, client: 203.0.113.45
How do I fix this?`,
  },
  {
    label: "K8s secret + AWS keys",
    file: "secret.yaml",
    text: `apiVersion: v1
kind: Secret
metadata:
  name: app-secrets
stringData:
  AWS_ACCESS_KEY_ID: AKIAIOSFODNN7EXAMPLE
  AWS_SECRET_ACCESS_KEY: wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY
  REDIS_PASSWORD: "r3d1s-pa55"
# pod can't read these, is this the right way to store secrets?`,
  },
  {
    label: "Registry + K8s cluster",
    file: "release.sh",
    text: `docker build -t registry.acmecloudhq.com/acmeplatformteam/ac-website:1.4.2 .
docker push registry.acmecloudhq.com/acmeplatformteam/ac-website:1.4.2
kubectl --context do-sgp1-ac-k8s-01 -n ac-website set image deploy/ac-website web=registry.acmecloudhq.com/acmeplatformteam/ac-website:1.4.2
# Error: ImagePullBackOff, the ac-website pods can't pull from the registry. Why?`,
  },
  {
    label: "AIOps alert + logs",
    file: "alert.json",
    text: `[FIRING] KubePodCrashLooping {cluster="do-sgp1-ac-k8s-01", namespace="ac-prod", pod="ac-website-7d9f8c-x2b4", instance="198.51.100.14:9100"}
{"level":"error","service":"checkout-api","node_name":"ip-192-0-2-34.ec2.internal","db_name":"ac_orders","msg":"charge failed card=4111 1111 1111 1111"}
SENTRY_DSN=https://0123456789abcdef0123456789abcdef@o123456.ingest.sentry.io/789
# Summarize the incident and suggest the root cause`,
  },
  {
    label: "Cloud deploy (AWS/Azure/GCP)",
    file: "deploy-cloud.sh",
    text: `aws eks update-kubeconfig --name ac-prod-eks --region ap-southeast-1
aws s3 cp build.zip s3://ac-artifacts-prod/releases/v1.2.zip
# role arn:aws:iam::123456789012:role/GithubDeployRole, vpc-0abc1234def567890
az aks get-credentials --ids /subscriptions/1b2c3d4e-1111-2222-3333-444455556666/resourceGroups/rg-ac-prod/providers/Microsoft.ContainerService/managedClusters/aks-ac-prod
AZURE_OPENAI_ENDPOINT=https://ac-openai-prod.openai.azure.com/
gcloud config set project ac-platform-prod
kubectl create secret generic app-env --from-literal=DB_PASS=Sup3rS3cret! --from-literal=HF_TOKEN=hf_AbCdEfGhIjKlMnOpQrStUvWxYz0123456789
ssh -i ~/.ssh/id_ed25519 deploy@192.0.2.21 "sudo systemctl restart app"
# Deploy fails with AccessDenied on the bucket, what is wrong?`,
  },
  {
    label: "CI deploy script",
    file: "deploy.sh",
    text: `docker login -u deploy -p dckr_pat_7hG2kLmN9pQrStUvWxYz123 registry.example.com
curl -H "Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJkZXBsb3kifQ.4pcPyMD09olPSyXnrXCjTwXyr4BsezdI1AVTmud2fU4" https://198.51.100.40/api/deploy
mysql -u root -pRootPw2024 -h 192.0.2.5 -e "show databases"
# review this deploy script`,
  },
];

export const EXAMPLES: { input: string; output: string; type: string }[] = [
  { input: "198.51.100.24", output: "198.xx.xxx.24", type: "IP" },
  { input: "registry.acmecloudhq.com/acmeplatformteam/ac-website", output: "registry.acmxxxxxdhq.com/acmexxxxxxxxteam/ac-xxxxxte", type: "HOST" },
  { input: "do-sgp1-ac-k8s-01", output: "do-sxxx-xx-xxs-01", type: "CLUSTER" },
  { input: "git@gitlab.acme.io:team/api.git", output: "git@gitlab.axxe.io:txxm/api.git", type: "PATH" },
  { input: 'pod="ac-website-7d9f8c-x2b4"', output: 'pod="ac-xxxxxte-7d9f8c-x2b4"', type: "RESOURCE" },
  { input: "arn:aws:iam::123456789012:role/GithubDeployRole", output: "arn:aws:iam::[AWS_ACCOUNT_1]:role/GithxxxxxxxxRole", type: "CLOUD_RES" },
  { input: "s3://ac-artifacts-prod/releases", output: "s3://ac-arxxxxxxx-prod/releases", type: "BUCKET" },
  { input: "ip-192-0-2-34.ec2.internal", output: "ip-192-x-x-34.ec2.internal", type: "NODE" },
  { input: "DB_PASSWORD=hunter2", output: "DB_PASSWORD=[SECRET_1]", type: "SECRET" },
  { input: "postgres://u:p4ss@db01.internal", output: "postgres://u:[PASSWORD_1]@dxx1.internal", type: "PASSWORD" },
  { input: "AKIAIOSFODNN7EXAMPLE", output: "[AWS_ACCESS_KEY_1]", type: "AWS_ACCESS_KEY" },
  { input: "Bearer eyJhbGciOi…", output: "Bearer [JWT_1]", type: "JWT" },
  { input: "jane.dev@company.com", output: "jaxx.xev@coxxxny.com", type: "EMAIL" },
  { input: "-----BEGIN RSA PRIVATE KEY-----…", output: "[PRIVATE_KEY_1]", type: "PRIVATE_KEY" },
  { input: "${GITHUB_TOKEN}  ·  -p 8080:80", output: "kept as is", type: "KEPT" },
];
