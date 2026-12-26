import { Growth2Batch1MongoRepository } from "./growth2Batch1Repository";
import { Growth2Batch2MongoRepository } from "./growth2Batch2Repository";
import { Growth2Batch3MongoRepository } from "./growth2Batch3Repository";
import { Growth2Batch4MongoRepository } from "./growth2Batch4Repository";
import { Growth2Batch5MongoRepository } from "./growth2Batch5Repository";
import { Growth2Batch6MongoRepository } from "./growth2Batch6Repository";
import { Growth2Batch7MongoRepository } from "./growth2Batch7Repository";
import { Growth2Batch8MongoRepository } from "./growth2Batch8Repository";
import { Growth2Batch9MongoRepository } from "./growth2Batch9Repository";
import { Growth2Batch10MongoRepository } from "./growth2Batch10Repository";
import { Growth2Batch11MongoRepository } from "./growth2Batch11Repository";
import { Growth2Batch12MongoRepository } from "./growth2Batch12Repository";
import { Growth2Batch13MongoRepository } from "./growth2Batch13Repository";
import { Growth2Batch14MongoRepository } from "./growth2Batch14Repository";
import { Growth2Batch15MongoRepository } from "./growth2Batch15Repository";
import { Growth2Batch16MongoRepository } from "./growth2Batch16Repository";
import { Growth2Repository, Growth2Record } from "./growth2Repository";

export const growth2Repositories: readonly Growth2Repository<Growth2Record>[] =
  [
    new Growth2Batch1MongoRepository(),
    new Growth2Batch2MongoRepository(),
    new Growth2Batch3MongoRepository(),
    new Growth2Batch4MongoRepository(),
    new Growth2Batch5MongoRepository(),
    new Growth2Batch6MongoRepository(),
    new Growth2Batch7MongoRepository(),
    new Growth2Batch8MongoRepository(),
    new Growth2Batch9MongoRepository(),
    new Growth2Batch10MongoRepository(),
    new Growth2Batch11MongoRepository(),
    new Growth2Batch12MongoRepository(),
    new Growth2Batch13MongoRepository(),
    new Growth2Batch14MongoRepository(),
    new Growth2Batch15MongoRepository(),
    new Growth2Batch16MongoRepository(),
  ];
