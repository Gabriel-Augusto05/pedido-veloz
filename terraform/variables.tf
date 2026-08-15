variable "aws_region" {
  description = "Regiao AWS onde o cluster e a rede serao provisionados"
  type        = string
  default     = "sa-east-1" # Sao Paulo - menor latencia para o publico da Loja Veloz
}

variable "project_name" {
  description = "Nome do projeto, usado como prefixo/tag em todos os recursos"
  type        = string
  default     = "pedidos-veloz"
}

variable "environment" {
  description = "Ambiente (dev, staging, prod)"
  type        = string
  default     = "prod"
}

variable "vpc_cidr" {
  description = "Bloco CIDR da VPC"
  type        = string
  default     = "10.20.0.0/16"
}

variable "cluster_version" {
  description = "Versao do Kubernetes no EKS"
  type        = string
  default     = "1.30"
}

variable "node_instance_types" {
  description = "Tipos de instancia do node group padrao"
  type        = list(string)
  default     = ["t3.medium"]
}

variable "node_min_size" {
  description = "Minimo de nodes no autoscaling do cluster"
  type        = number
  default     = 2
}

variable "node_max_size" {
  description = "Maximo de nodes no autoscaling do cluster (suporta o pico da campanha)"
  type        = number
  default     = 6
}
