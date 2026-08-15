# Modulo VPC - esqueleto
#
# Estrutura pretendida (a ser detalhada pela equipe de plataforma):
#   - 1 VPC com CIDR configuravel (var.vpc_cidr)
#   - 3 subnets publicas (uma por AZ) para o Load Balancer / NAT Gateway
#   - 3 subnets privadas (uma por AZ) onde os nodes do EKS e os pods residem,
#     seguindo o principio de menor exposicao (workloads nao ficam acessiveis
#     diretamente da internet)
#   - NAT Gateway(s) para permitir saida (egress) das subnets privadas
#   - Route tables associadas a cada subnet
#
# Por simplicidade e clareza do esqueleto, recomenda-se usar o modulo oficial
# "terraform-aws-modules/vpc/aws" ja testado pela comunidade, em vez de reescrever
# route tables e NAT gateways do zero:
#
# module "vpc" {
#   source  = "terraform-aws-modules/vpc/aws"
#   version = "~> 5.8"
#
#   name = "${var.project_name}-${var.environment}"
#   cidr = var.vpc_cidr
#
#   azs             = ["${var.aws_region}a", "${var.aws_region}b", "${var.aws_region}c"]
#   private_subnets = [cidrsubnet(var.vpc_cidr, 4, 0), cidrsubnet(var.vpc_cidr, 4, 1), cidrsubnet(var.vpc_cidr, 4, 2)]
#   public_subnets  = [cidrsubnet(var.vpc_cidr, 4, 8), cidrsubnet(var.vpc_cidr, 4, 9), cidrsubnet(var.vpc_cidr, 4, 10)]
#
#   enable_nat_gateway = true
#   single_nat_gateway = var.environment != "prod" # em prod, 1 NAT por AZ (alta disponibilidade)
#
#   tags = {
#     Project     = var.project_name
#     Environment = var.environment
#     "kubernetes.io/cluster/${var.project_name}-${var.environment}" = "shared"
#   }
# }

# Placeholder de recurso para o esqueleto ficar "plan-able" sem dependencia externa.
# Remover ao integrar o modulo oficial acima.
resource "aws_vpc" "this" {
  cidr_block           = var.vpc_cidr
  enable_dns_support   = true
  enable_dns_hostnames = true

  tags = {
    Name        = "${var.project_name}-${var.environment}"
    Project     = var.project_name
    Environment = var.environment
  }
}
