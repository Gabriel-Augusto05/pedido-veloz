terraform {
  required_version = ">= 1.7.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.60"
    }
    kubernetes = {
      source  = "hashicorp/kubernetes"
      version = "~> 2.31"
    }
  }

  # Backend remoto (S3 + DynamoDB para lock de state): evita que dois membros do time
  # apliquem infraestrutura simultaneamente e mantem o state fora de maquinas locais.
  # Os valores reais (bucket/table/region) sao passados via -backend-config no CI,
  # nunca hardcoded aqui, para permitir reuso entre ambientes (dev/staging/prod).
  backend "s3" {
    key            = "pedidos-veloz/terraform.tfstate"
    encrypt        = true
    dynamodb_table = "pedidos-veloz-tf-locks"
  }
}

provider "aws" {
  region = var.aws_region
}
