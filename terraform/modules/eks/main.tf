# Modulo EKS - esqueleto
#
# Estrutura pretendida: cluster Kubernetes gerenciado (EKS) com um node group
# gerenciado com autoscaling (min/max configuraveis via variaveis), IRSA (IAM Roles
# for Service Accounts) habilitado para permitir que pods assumam roles IAM com
# minimo privilegio (ex.: acesso ao Secrets Manager) e logging de auditoria da API
# do Kubernetes habilitado (CloudWatch).
#
# Recomenda-se usar o modulo oficial "terraform-aws-modules/eks/aws", que ja
# implementa boas praticas (IRSA, OIDC provider, add-ons gerenciados):
#
# module "eks" {
#   source  = "terraform-aws-modules/eks/aws"
#   version = "~> 20.0"
#
#   cluster_name    = "${var.project_name}-${var.environment}"
#   cluster_version = var.cluster_version
#
#   vpc_id     = var.vpc_id
#   subnet_ids = var.private_subnet_ids
#
#   enable_irsa = true
#
#   cluster_enabled_log_types = ["api", "audit", "authenticator"]
#
#   eks_managed_node_groups = {
#     default = {
#       instance_types = var.node_instance_types
#       min_size       = var.node_min_size
#       max_size       = var.node_max_size
#       desired_size   = var.node_min_size
#
#       labels = { workload = "pedidos-veloz" }
#     }
#   }
#
#   tags = {
#     Project     = var.project_name
#     Environment = var.environment
#   }
# }

# Placeholder minimo para o esqueleto ficar "plan-able" isoladamente.
# Remover ao integrar o modulo oficial acima.
resource "aws_eks_cluster" "this" {
  name     = "${var.project_name}-${var.environment}"
  role_arn = aws_iam_role.eks_cluster.arn
  version  = var.cluster_version

  vpc_config {
    subnet_ids = var.private_subnet_ids
  }

  tags = {
    Project     = var.project_name
    Environment = var.environment
  }
}

resource "aws_iam_role" "eks_cluster" {
  name = "${var.project_name}-${var.environment}-eks-cluster-role"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Action    = "sts:AssumeRole"
      Effect    = "Allow"
      Principal = { Service = "eks.amazonaws.com" }
    }]
  })
}
