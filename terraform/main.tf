# Modulo raiz: compoe a rede (VPC) e o cluster gerenciado (EKS).
# Este e um ESQUELETO de IaC, conforme solicitado no desafio: define a estrutura,
# variaveis e organizacao em modulos, mas os modulos internos (./modules/vpc e
# ./modules/eks) contem apenas os recursos essenciais comentados, prontos para serem
# expandidos pela equipe de plataforma antes da aplicacao real em conta AWS.
#
# Justificativa da escolha de ferramenta/abordagem esta no relatorio tecnico (secao IaC).

module "vpc" {
  source = "./modules/vpc"

  project_name = var.project_name
  environment  = var.environment
  vpc_cidr     = var.vpc_cidr
}

module "eks" {
  source = "./modules/eks"

  project_name         = var.project_name
  environment          = var.environment
  cluster_version      = var.cluster_version
  vpc_id               = module.vpc.vpc_id
  private_subnet_ids   = module.vpc.private_subnet_ids
  node_instance_types  = var.node_instance_types
  node_min_size        = var.node_min_size
  node_max_size        = var.node_max_size
}
