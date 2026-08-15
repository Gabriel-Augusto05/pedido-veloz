output "cluster_name" {
  description = "Nome do cluster EKS provisionado"
  value       = module.eks.cluster_name
}

output "cluster_endpoint" {
  description = "Endpoint da API do Kubernetes"
  value       = module.eks.cluster_endpoint
  sensitive   = true
}

output "vpc_id" {
  description = "ID da VPC provisionada"
  value       = module.vpc.vpc_id
}
